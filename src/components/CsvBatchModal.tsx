import React, { useMemo, useRef, useState } from 'react';
import { FileSpreadsheet, Layers, Sparkles, Upload, X } from 'lucide-react';
import { CadPanel, CadTextElement, SheetConfig } from '../types/cad';
import {
  CsvBatchResult,
  generateCsvBatchPanels,
  parseCsvTable,
} from '../engine/csvBatchEngine';

interface CsvBatchModalProps {
  open: boolean;
  onClose: () => void;
  panels: CadPanel[];
  textElements: CadTextElement[];
  sheetConfig: SheetConfig;
  onApplyBatch: (result: CsvBatchResult) => void;
}

const SAMPLE_CSV = `nome,cargo
Ana Clara,Arquiteta
Bruno Silva,Marceneiro
Camila Souza,Designer
Diego Costa,Engenheiro
Elena Martins,Ceramista
Felipe Rocha,Luthier`;

export const CsvBatchModal: React.FC<CsvBatchModalProps> = ({
  open,
  onClose,
  panels,
  textElements,
  sheetConfig,
  onApplyBatch,
}) => {
  const [rawText, setRawText] = useState(SAMPLE_CSV);
  const [useTrueShapeNest, setUseTrueShapeNest] = useState(true);
  const [spacingMm, setSpacingMm] = useState(Math.max(2, sheetConfig.spacingMm || 5));
  const [maxCopies, setMaxCopies] = useState(30);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const parsed = useMemo(() => parseCsvTable(rawText), [rawText]);
  const hasTemplate = useMemo(
    () => panels.some((p) => !p.hidden && p.paths.length > 0),
    [panels]
  );

  if (!open) return null;

  const handleFileUpload = (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRawText(reader.result);
        setErrorMsg(null);
      }
    };
    reader.readAsText(file, 'utf-8');
    ev.target.value = '';
  };

  const handleGenerate = () => {
    if (!hasTemplate) {
      setErrorMsg('Adicione ou mantenha pelo menos uma peça visível na chapa como molde.');
      return;
    }
    if (parsed.rows.length === 0) {
      setErrorMsg('Cole uma lista de nomes ou carregue um arquivo CSV com pelo menos 1 linha.');
      return;
    }
    const result = generateCsvBatchPanels(panels, textElements, parsed.rows, sheetConfig, {
      maxCopies: Math.max(1, Math.min(100, maxCopies)),
      useTrueShapeNest,
      spacingMm: Math.max(1, spacingMm),
    });
    if (result.panels.length === 0) {
      setErrorMsg('Não foi possível gerar cópias — verifique o molde e os dados.');
      return;
    }
    setErrorMsg(null);
    onApplyBatch(result);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl rounded-xl border border-edge bg-panel text-ink shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between border-b border-edge px-4 py-3 bg-surface">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="h-4 w-4 text-emerald-400" />
            <div>
              <h2 className="text-sm font-semibold">Produção em Lote / Dados Variáveis (CSV)</h2>
              <p className="text-[11px] text-subtle">
                Multiplica o molde atual trocando placeholders <code className="font-mono">{`{{nome}}`}</code> ou centralizando cada linha
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-subtle hover:bg-panel hover:text-ink"
            aria-label="Fechar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setRawText(SAMPLE_CSV);
                setErrorMsg(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-edge bg-surface px-2.5 py-1 text-[11px] font-medium hover:bg-edge/40"
            >
              <Sparkles className="h-3 w-3 text-amber-400" />
              Carregar Exemplo (6 Nomes)
            </button>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-md border border-edge bg-surface px-2.5 py-1 text-[11px] font-medium hover:bg-edge/40"
            >
              <Upload className="h-3 w-3 text-sky-400" />
              Importar .CSV / .TXT
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.txt,.tsv"
              className="hidden"
              onChange={handleFileUpload}
            />
            <span className="ml-auto text-[11px] font-mono text-subtle">
              {parsed.rows.length} linha(s) · {parsed.headers.length} coluna(s)
            </span>
          </div>

          <textarea
            value={rawText}
            onChange={(e) => {
              setRawText(e.target.value);
              setErrorMsg(null);
            }}
            rows={6}
            placeholder={`nome,mesa\nMaria,01\nJoão,02`}
            className="w-full rounded-lg border border-edge bg-surface px-3 py-2 text-xs font-mono text-ink focus:outline-none focus:border-emerald-500"
          />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 rounded-lg border border-edge bg-surface/60 p-3">
            <label className="flex flex-col gap-1 text-[11px] text-subtle">
              Limite de Cópias (máx. 100)
              <input
                type="number"
                min={1}
                max={100}
                value={maxCopies}
                onChange={(e) => setMaxCopies(Number(e.target.value) || 1)}
                className="rounded border border-edge bg-panel px-2 py-1 text-xs text-ink font-mono"
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px] text-subtle">
              Espaçamento (mm)
              <input
                type="number"
                min={1}
                max={40}
                step={0.5}
                value={spacingMm}
                onChange={(e) => setSpacingMm(Number(e.target.value) || 2)}
                className="rounded border border-edge bg-panel px-2 py-1 text-xs text-ink font-mono"
              />
            </label>
            <label className="flex items-center gap-2 pt-4 text-[11px] text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={useTrueShapeNest}
                onChange={(e) => setUseTrueShapeNest(e.target.checked)}
                className="accent-emerald-500"
              />
              Nesting True-Shape
            </label>
          </div>

          {parsed.rows.length > 0 && (
            <div className="rounded-lg border border-edge overflow-hidden">
              <div className="bg-surface px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-subtle flex items-center justify-between">
                <span>Pré-visualização (primeiras 6 linhas)</span>
                <span className="font-mono">Delimitador: {parsed.delimiter === 'line' ? '1 por linha' : `"${parsed.delimiter}"`}</span>
              </div>
              <div className="overflow-x-auto max-h-36">
                <table className="w-full text-left text-[11px]">
                  <thead className="bg-surface/40 text-subtle">
                    <tr>
                      <th className="px-2.5 py-1 font-mono">#</th>
                      {parsed.headers.map((h) => (
                        <th key={h} className="px-2.5 py-1 font-medium">
                          {`{{${h}}}`}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {parsed.rows.slice(0, 6).map((row, idx) => (
                      <tr key={idx} className="border-t border-edge/60">
                        <td className="px-2.5 py-1 font-mono text-subtle">{idx + 1}</td>
                        {parsed.headers.map((h) => (
                          <td key={h} className="px-2.5 py-1">
                            {row[h]}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {errorMsg && (
            <p className="rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {errorMsg}
            </p>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-edge bg-surface px-4 py-2.5">
          <span className="inline-flex items-center gap-1.5 text-[11px] text-subtle">
            <Layers className="h-3.5 w-3.5" />
            Molde: {panels.filter((p) => !p.hidden).length} peça(s) ativa(s)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-edge px-3 py-1.5 text-xs hover:bg-panel"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleGenerate}
              className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              Gerar Lote Personalizado
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
