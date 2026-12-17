import React, { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { PatternCategory, PatternDefinition } from '../types/cad';
import { buildPatternPreviewShapes, PATTERN_CATALOG } from '../engine/patternEngine';

interface PatternPickerModalProps {
  open: boolean;
  selectedPatternId: string;
  onSelect: (patternId: string) => void;
  onClose: () => void;
}

const CATEGORIES: PatternCategory[] = [
  'Todos',
  'Geométrico',
  'Japonês & Chinês',
  'Islâmico & Étnico',
  'Hexágonos & Triângulos',
  'Círculos & Pontos',
  'Ondas & Escamas',
  'Linhas & Têxtil',
  'Dobradiças Flexíveis',
  'Radial & Orgânico',
  'Folhas, Flores & Estrelas',
  'Datas & Especiais',
];

// Memoized per-tile preview so rendering 80+ procedural SVG patterns is instantaneous & jank-free
const PatternTile: React.FC<{
  pat: PatternDefinition;
  isSelected: boolean;
  onChoose: (id: string) => void;
}> = React.memo(({ pat, isSelected, onChoose }) => {
  const shapes = useMemo(() => buildPatternPreviewShapes(pat.id), [pat.id]);
  const isLineStyle = pat.styleKind === 'lines';

  return (
    <button
      type="button"
      onClick={() => onChoose(pat.id)}
      title={pat.description}
      className={`group rounded-xl border p-2.5 text-left transition-all flex flex-col ${
        isSelected
          ? 'border-[#3b82f6] bg-[#3b82f6]/12 ring-1 ring-[#3b82f6]'
          : 'border-hairline surface-elevated hover:border-[#3b82f6]/65'
      }`}
    >
      <div className="relative w-full aspect-[120/76] rounded-lg overflow-hidden bg-[#0b1220] border border-white/5">
        <svg viewBox="0 0 120 76" className="w-full h-full block">
          {shapes.map((sh, idx) =>
            sh.closed && !isLineStyle ? (
              <path
                key={idx}
                d={sh.d}
                fill="#4f8df9"
                fillOpacity="0.92"
                stroke="#0b1220"
                strokeWidth="0.6"
              />
            ) : (
              <path
                key={idx}
                d={sh.d}
                fill="none"
                stroke="#5897ff"
                strokeWidth="1.25"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )
          )}
        </svg>
        <div className="absolute bottom-2 left-1/2 -translate-x-1/2 max-w-[92%] truncate px-2.5 py-0.5 rounded-md bg-[#0b1220]/90 border border-white/10 text-[11px] font-medium text-white">
          {pat.name}
        </div>
      </div>
      <div className="mt-2 flex items-center justify-between text-[11px] px-0.5 gap-2">
        <span className="text-muted truncate">{pat.category}</span>
        <span className="font-mono text-[10px] text-subtle shrink-0">
          {isLineStyle ? 'Linhas/Risco' : `Web ${pat.defaultWebMm}mm`}
        </span>
      </div>
    </button>
  );
});

PatternTile.displayName = 'PatternTile';

export const PatternPickerModal: React.FC<PatternPickerModalProps> = ({
  open,
  selectedPatternId,
  onSelect,
  onClose,
}) => {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<PatternCategory>('Todos');
  const [styleFilter, setStyleFilter] = useState<'all' | 'fill' | 'lines'>('all');

  const categoryCounts = useMemo(() => {
    const counts = new Map<PatternCategory, number>();
    counts.set('Todos', PATTERN_CATALOG.length);
    for (const pat of PATTERN_CATALOG) {
      counts.set(pat.category, (counts.get(pat.category) ?? 0) + 1);
    }
    return counts;
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return PATTERN_CATALOG.filter((pat) => {
      if (category !== 'Todos' && pat.category !== category) return false;
      if (styleFilter !== 'all' && (pat.styleKind ?? 'fill') !== styleFilter) return false;
      if (!q) return true;
      return (
        pat.name.toLowerCase().includes(q) ||
        pat.category.toLowerCase().includes(q) ||
        pat.description.toLowerCase().includes(q) ||
        pat.id.toLowerCase().includes(q)
      );
    });
  }, [search, category, styleFilter]);

  if (!open) return null;

  const handleChoose = (id: string) => {
    onSelect(id);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="w-full max-w-5xl rounded-xl border border-hairline surface-panel shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-hairline">
          <div>
            <h2 className="font-display font-semibold text-base">
              Biblioteca de Padrões Laser ({PATTERN_CATALOG.length} modelos)
            </h2>
            <p className="text-xs text-muted mt-0.5">
              Corte vazado, gravação, dobradiças flexíveis (Living Hinges), Voronoi, quebra-cabeça, orientais e mais.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-muted hover:text-[var(--text-primary)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search + Style Filter + Category Strip */}
        <div className="px-5 py-3 border-b border-hairline space-y-2.5 surface-elevated">
          <div className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Pesquisar entre ${PATTERN_CATALOG.length} padrões (ex: Living Hinge, Voronoi, Jigsaw, Asanoha, Marroquino, Mandala)...`}
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-hairline surface-panel text-xs focus:outline-none focus:border-[#3b82f6]"
              />
            </div>

            <div className="flex items-center gap-1 p-0.5 rounded-lg border border-hairline surface-panel text-[11px]">
              {(
                [
                  ['all', 'Todos'],
                  ['fill', 'Vazados'],
                  ['lines', 'Linhas / Dobradiças'],
                ] as const
              ).map(([val, lbl]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setStyleFilter(val)}
                  className={`px-2.5 py-1.5 rounded font-medium transition-colors ${
                    styleFilter === val
                      ? 'bg-[#3b82f6] text-white'
                      : 'text-muted hover:text-[var(--text-primary)]'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {CATEGORIES.map((cat) => {
              const count = categoryCounts.get(cat) ?? 0;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                    category === cat
                      ? 'bg-[#3b82f6] text-white border-[#3b82f6]'
                      : 'border-hairline surface-panel text-muted hover:text-[var(--text-primary)]'
                  }`}
                >
                  {cat} <span className="opacity-70 font-mono">({count})</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 3-Column Visual Tile Grid */}
        <div className="p-5 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3.5">
          {filtered.map((pat) => (
            <PatternTile
              key={pat.id}
              pat={pat}
              isSelected={pat.id === selectedPatternId}
              onChoose={handleChoose}
            />
          ))}

          {filtered.length === 0 && (
            <div className="col-span-full py-10 text-center text-xs text-muted">
              Nenhum padrão encontrado para &ldquo;{search}&rdquo;.
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-hairline flex items-center justify-between surface-elevated text-xs">
          <span className="text-muted">
            Exibindo <strong>{filtered.length}</strong> de {PATTERN_CATALOG.length} padrões vetoriais
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-md border border-hairline surface-panel text-xs text-muted hover:text-[var(--text-primary)]"
          >
            Cancelar
          </button>
        </div>
      </div>
    </div>
  );
};
