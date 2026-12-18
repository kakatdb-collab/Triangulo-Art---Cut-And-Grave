import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Cpu,
  Download,
  RefreshCw,
  Save,
  Search,
  Upload,
  X,
} from 'lucide-react';
import {
  EepromCategory,
  GRBL_EEPROM_CATALOG,
  buildDefaultVirtualEeprom,
} from '../data/grblEepromCatalog';
import { grblController } from '../engine/grblController';
import { MachineProfile } from '../types/cad';

interface EepromEditorModalProps {
  open: boolean;
  connected: boolean;
  machine: MachineProfile;
  remoteStationName?: string | null;
  onSendCommand?: (cmd: string) => Promise<void>;
  onClose: () => void;
}

const CATEGORIES: Array<'Todas' | EepromCategory> = [
  'Todas',
  'Laser & Spindle',
  'Dimensões da Mesa',
  'Velocidade & Aceleração',
  'Calibração (Passos/mm)',
  'Limites & Homing',
  'Motores & Sinais',
];

export const EepromEditorModal: React.FC<EepromEditorModalProps> = ({
  open,
  connected,
  machine,
  remoteStationName = null,
  onSendCommand,
  onClose,
}) => {
  const isRemote = Boolean(remoteStationName);
  const [liveEeprom, setLiveEeprom] = useState<Record<number, number>>(() =>
    grblController.getEeprom()
  );
  const [draftValues, setDraftValues] = useState<Record<number, string>>({});
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<'Todas' | EepromCategory>('Todas');
  const [busyCode, setBusyCode] = useState<number | null>(null);
  const [savedCode, setSavedCode] = useState<number | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const unsub = grblController.subscribeEeprom((map) => {
      setLiveEeprom(map);
      setDraftValues((prev) => {
        const next: Record<number, string> = { ...prev };
        for (const [k, v] of Object.entries(map)) {
          next[Number(k)] = String(v);
        }
        return next;
      });
    });
    if (connected && !isRemote) {
      void handleReadEeprom();
    } else {
      const defaults = buildDefaultVirtualEeprom(machine);
      setLiveEeprom(defaults);
      const strMap: Record<number, string> = {};
      for (const [k, v] of Object.entries(defaults)) {
        strMap[Number(k)] = String(v);
      }
      setDraftValues(strMap);
      if (isRemote) {
        setStatusMsg(
          `Modo Remoto (${remoteStationName}): ao gravar qualquer parâmetro $XX, o comando será enviado à máquina remota.`
        );
      }
    }
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, connected, machine.id, isRemote]);

  const handleReadEeprom = async () => {
    if (!connected) return;
    setReading(true);
    try {
      if (isRemote && onSendCommand) {
        setStatusMsg(`Enviando leitura $$ para a máquina remota "${remoteStationName}"...`);
        await onSendCommand('$$');
        setStatusMsg(`Comando $$ enviado para "${remoteStationName}".`);
      } else {
        setStatusMsg('Lendo parâmetros $$ da controladora GRBL...');
        await grblController.readEeprom();
        setStatusMsg('Parâmetros $$ atualizados da controladora.');
      }
    } finally {
      setReading(false);
    }
  };

  const handleWriteSingle = async (code: number) => {
    if (!connected) {
      setStatusMsg('Conecte a máquina (USB ou GRBL Virtual) para gravar na EEPROM.');
      return;
    }
    const raw = draftValues[code];
    const num = Number(raw);
    if (!Number.isFinite(num)) {
      setStatusMsg(`Valor inválido para $${code}.`);
      return;
    }
    setBusyCode(code);
    try {
      if (isRemote && onSendCommand) {
        await onSendCommand(`$${code}=${num}`);
        setLiveEeprom((prev) => ({ ...prev, [code]: num }));
        setSavedCode(code);
        setStatusMsg(`Parâmetro $${code}=${num} enviado para a máquina remota "${remoteStationName}".`);
      } else {
        await grblController.writeEepromParam(code, num);
        setSavedCode(code);
        setStatusMsg(`Parâmetro $${code}=${num} gravado na EEPROM com sucesso.`);
      }
      window.setTimeout(() => setSavedCode((prev) => (prev === code ? null : prev)), 2000);
    } finally {
      setBusyCode(null);
    }
  };

  const handleDownloadBackup = (format: 'json' | 'txt') => {
    const source = Object.keys(liveEeprom).length > 0 ? liveEeprom : buildDefaultVirtualEeprom(machine);
    const codes = Object.keys(source)
      .map(Number)
      .sort((a, b) => a - b);
    const dateStamp = new Date().toISOString().slice(0, 10);
    const slug = machine.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32);

    let blob: Blob;
    let filename: string;
    if (format === 'json') {
      const payload = {
        app: 'Cut And Grave',
        exportedAt: new Date().toISOString(),
        machineName: machine.name,
        eeprom: source,
      };
      blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      filename = `eeprom-backup-${slug}-${dateStamp}.json`;
    } else {
      const lines = [
        `; Backup EEPROM GRBL ($$) — Cut And Grave`,
        `; Máquina: ${machine.name}`,
        `; Data: ${new Date().toLocaleString('pt-BR')}`,
        ...codes.map((c) => `$${c}=${source[c]}`),
      ];
      blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
      filename = `eeprom-backup-${slug}-${dateStamp}.txt`;
    }

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg(`Backup ${format.toUpperCase()} salvo (${codes.length} parâmetros).`);
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed: Record<number, number> = {};
      if (file.name.toLowerCase().endsWith('.json')) {
        const json = JSON.parse(text) as { eeprom?: Record<string, number> } | Record<string, number>;
        const map =
          json && typeof json === 'object' && 'eeprom' in json && json.eeprom
            ? json.eeprom
            : (json as Record<string, number>);
        for (const [k, v] of Object.entries(map)) {
          const code = Number(String(k).replace('$', ''));
          const val = Number(v);
          if (Number.isFinite(code) && Number.isFinite(val)) {
            parsed[code] = val;
          }
        }
      } else {
        for (const line of text.split(/\r?\n/)) {
          const m = line.trim().match(/^\$(\d+)=(-?\d+(?:\.\d+)?)/);
          if (m) {
            parsed[parseInt(m[1], 10)] = parseFloat(m[2]);
          }
        }
      }

      const count = Object.keys(parsed).length;
      if (count === 0) {
        setStatusMsg('Nenhum parâmetro $XX=valor encontrado no arquivo de backup.');
        return;
      }

      if (connected) {
        if (isRemote && onSendCommand) {
          const entries = Object.entries(parsed);
          for (const [k, v] of entries) {
            await onSendCommand(`$${k}=${v}`);
          }
          setLiveEeprom(parsed);
          setStatusMsg(`Backup enviado para a máquina remota "${remoteStationName}" (${entries.length} parâmetros).`);
        } else {
          const written = await grblController.restoreEepromBackup(parsed);
          setStatusMsg(`Backup restaurado na controladora (${written} parâmetros gravados).`);
        }
      } else {
        setLiveEeprom(parsed);
        const nextDraft: Record<number, string> = {};
        for (const [k, v] of Object.entries(parsed)) nextDraft[Number(k)] = String(v);
        setDraftValues(nextDraft);
        setStatusMsg(
          `Backup carregado para visualização (${count} parâmetros). Conecte a máquina para gravar.`
        );
      }
    } catch {
      setStatusMsg('Erro ao ler o arquivo de backup. Use um arquivo .json ou .txt exportado.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const filteredCatalog = useMemo(() => {
    const q = search.trim().toLowerCase();
    return GRBL_EEPROM_CATALOG.filter((item) => {
      if (category !== 'Todas' && item.category !== category) return false;
      if (!q) return true;
      return (
        `$${item.code}`.includes(q) ||
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
      );
    });
  }, [search, category]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-4xl max-h-[88vh] rounded-xl border border-hairline surface-panel shadow-2xl flex flex-col overflow-hidden text-xs">
        {/* Header */}
        <div className="px-4 py-3 border-b border-hairline flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Cpu className="w-4 h-4 text-[var(--accent)] shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display font-semibold text-sm truncate">
                Editor & Backup EEPROM GRBL ($$) em Português
              </h2>
              <p className="text-[11px] text-muted truncate">
                {machine.name} · {connected ? 'Controladora conectada (gravação ao vivo)' : 'Modo leitura offline (conecte a máquina para gravar)'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md hover:bg-white/10 text-muted"
            aria-label="Fechar editor EEPROM"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Toolbar */}
        <div className="px-4 py-2.5 border-b border-hairline surface-elevated flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={!connected || reading}
              onClick={() => void handleReadEeprom()}
              className="px-2.5 py-1.5 rounded-md btn-accent font-semibold flex items-center gap-1.5 disabled:opacity-40"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${reading ? 'animate-spin' : ''}`} />
              Ler da Máquina ($$)
            </button>
            <button
              type="button"
              onClick={() => handleDownloadBackup('json')}
              className="px-2.5 py-1.5 rounded-md border border-hairline surface-panel hover:border-[var(--accent)] flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5 text-emerald-400" />
              Backup .JSON
            </button>
            <button
              type="button"
              onClick={() => handleDownloadBackup('txt')}
              className="px-2.5 py-1.5 rounded-md border border-hairline surface-panel hover:border-[var(--accent)] flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5 text-sky-400" />
              Backup .TXT ($$)
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-2.5 py-1.5 rounded-md border border-hairline surface-panel hover:border-[var(--accent)] flex items-center gap-1.5"
            >
              <Upload className="w-3.5 h-3.5 text-amber-400" />
              Restaurar Backup
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.txt,.nc,.gcode"
              onChange={(e) => void handleRestoreFile(e)}
              className="hidden"
            />
          </div>

          <div className="relative flex-1 min-w-[180px] max-w-xs">
            <Search className="w-3.5 h-3.5 text-subtle absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar $32, passos, aceleração..."
              className="w-full pl-8 pr-2.5 py-1.5 rounded-md border border-hairline surface-panel text-xs"
            />
          </div>
        </div>

        {/* Category Tabs */}
        <div className="px-4 py-2 border-b border-hairline flex items-center gap-1 overflow-x-auto">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap transition-colors ${
                category === cat
                  ? 'btn-accent'
                  : 'text-muted hover:text-[var(--text-primary)] surface-elevated'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {statusMsg && (
          <div className="px-4 py-1.5 bg-[var(--accent-soft)] border-b border-hairline text-[11px] text-[var(--accent)] font-medium">
            {statusMsg}
          </div>
        )}

        {/* Parameters List */}
        <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-hairline)]">
          {filteredCatalog.map((item) => {
            const currentVal = liveEeprom[item.code];
            const draft = draftValues[item.code] ?? (currentVal !== undefined ? String(currentVal) : '');
            const isDirty = currentVal !== undefined && String(currentVal) !== draft;
            const isSaved = savedCode === item.code;

            return (
              <div
                key={item.code}
                className="px-4 py-2.5 flex flex-wrap md:flex-nowrap items-center justify-between gap-3 hover:bg-white/[0.02]"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-1.5 py-0.5 rounded bg-white/5 border border-hairline font-mono text-[11px] font-bold text-[var(--accent)]">
                      ${item.code}
                    </span>
                    <span className="font-semibold text-xs">{item.name}</span>
                    <span className="text-[10px] font-mono text-subtle">({item.unit})</span>
                    {item.recommendedLaser && (
                      <span className="text-[10px] font-mono text-emerald-400">
                        Laser: ${item.code}={item.recommendedLaser}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-muted mt-0.5 leading-snug">{item.description}</p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {item.isBool ? (
                    <select
                      value={draft === '1' ? '1' : '0'}
                      onChange={(e) =>
                        setDraftValues((prev) => ({ ...prev, [item.code]: e.target.value }))
                      }
                      className="w-28 px-2 py-1 rounded border border-hairline surface-elevated font-mono text-xs"
                    >
                      <option value="0">0 (Desligado)</option>
                      <option value="1">1 (Ativado)</option>
                    </select>
                  ) : (
                    <input
                      type="number"
                      step="any"
                      value={draft}
                      onChange={(e) =>
                        setDraftValues((prev) => ({ ...prev, [item.code]: e.target.value }))
                      }
                      className="w-28 px-2 py-1 rounded border border-hairline surface-elevated font-mono tabular-nums text-right text-xs"
                    />
                  )}

                  <button
                    type="button"
                    disabled={!connected || busyCode === item.code}
                    onClick={() => void handleWriteSingle(item.code)}
                    className={`px-2.5 py-1 rounded font-medium flex items-center gap-1 transition-colors disabled:opacity-40 ${
                      isSaved
                        ? 'bg-emerald-600 text-white'
                        : isDirty
                          ? 'btn-accent'
                          : 'border border-hairline surface-elevated hover:border-[var(--accent)]'
                    }`}
                  >
                    {isSaved ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
                    {isSaved ? 'Salvo' : 'Gravar'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
