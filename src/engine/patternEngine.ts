import polygonClipping, { MultiPolygon, Polygon, Ring } from 'polygon-clipping';
import {
  CadPanel,
  LayerRole,
  PatternDefinition,
  PatternOverlayConfig,
  Point2D,
  VectorPath,
} from '../types/cad';
import {
  fromCanonicalPoint,
  getPanelSheetTransform,
  toCanonicalPoint,
} from './cadToolsEngine';

export interface RawPatternShape {
  points: Point2D[];
  closed: boolean;
}

export type StandalonePanelPreset =
  | 'rect-placa'
  | 'circle-mandala'
  | 'hex-coaster'
  | 'lamp-panel'
  | 'flex-hinge-sheet'
  | 'arch-decor';

export const STANDALONE_PANEL_PRESETS: Array<{
  id: StandalonePanelPreset;
  label: string;
  subtitle: string;
  defaultW: number;
  defaultH: number;
  suggestedPatternId?: string;
}> = [
  {
    id: 'rect-placa',
    label: 'Placa Retangular',
    subtitle: 'Quadro, divisória ou painel decorativo 180×120mm',
    defaultW: 180,
    defaultH: 120,
  },
  {
    id: 'circle-mandala',
    label: 'Círculo / Mandala',
    subtitle: 'Disco decorativo, sousplat ou relógio Ø160mm',
    defaultW: 160,
    defaultH: 160,
  },
  {
    id: 'hex-coaster',
    label: 'Porta-Copos Hex',
    subtitle: 'Brinde hexagonal 95×95mm pronto p/ vazado',
    defaultW: 95,
    defaultH: 95,
  },
  {
    id: 'lamp-panel',
    label: 'Painel Luminária',
    subtitle: 'Lateral de abajur vazado 120×220mm',
    defaultW: 120,
    defaultH: 220,
  },
  {
    id: 'flex-hinge-sheet',
    label: 'Chapa Dobrável',
    subtitle: 'MDF flexível com Living Hinge 200×120mm',
    defaultW: 200,
    defaultH: 120,
    suggestedPatternId: 'living-hinge-linear',
  },
  {
    id: 'arch-decor',
    label: 'Arco Decorativo',
    subtitle: 'Painel em arco / moldura 140×190mm',
    defaultW: 140,
    defaultH: 190,
  },
];

export const PATTERN_CATALOG: PatternDefinition[] = [
  // ==================== 1. GEOMÉTRICO (16) ====================
  { id: 'dots', name: 'Pontos (Dots)', category: 'Geométrico', description: 'Malha escalonada de círculos vazados para ventilação ou acabamento.', defaultWebMm: 2.2, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'honeycomb', name: 'Colmeia (Honeycomb)', category: 'Geométrico', description: 'Hexágonos clássicos de alta resistência mecânica.', defaultWebMm: 2.0, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'squares', name: 'Quadrados Arredondados', category: 'Geométrico', description: 'Grade moderna de quadrados com cantos suaves.', defaultWebMm: 2.4, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'diamonds', name: 'Losangos (Diamonds)', category: 'Geométrico', description: 'Diamantes alinhados em grade diagonal elegante.', defaultWebMm: 2.0, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'triangles', name: 'Triângulos Alternados', category: 'Geométrico', description: 'Triângulos equiláteros alternados para cima e para baixo.', defaultWebMm: 1.8, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'slots', name: 'Fendas (Slots)', category: 'Geométrico', description: 'Cápsulas horizontais escalonadas — ideal para ventilação.', defaultWebMm: 2.4, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'bricks', name: 'Tijolos (Bricks)', category: 'Geométrico', description: 'Blocos retangulares em amarração tipo alvenaria.', defaultWebMm: 2.2, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'crosses', name: 'Cruzes (Crosses)', category: 'Geométrico', description: 'Cruzes gregas escalonadas com ótimo balanço de ponte.', defaultWebMm: 2.0, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'stars', name: 'Estrelas 5 Pontas', category: 'Geométrico', description: 'Estrelas clássicas em malha alternada.', defaultWebMm: 2.2, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'octagons-squares', name: 'Octógonos & Losangos', category: 'Geométrico', description: 'Mosaico clássico 4.8.8 de octógonos e quadrados girados.', defaultWebMm: 1.8, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'checkerboard', name: 'Xadrez (Checkerboard)', category: 'Geométrico', description: 'Tabuleiro alternado para gravação ou vazado com pontes.', defaultWebMm: 2.0, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'cubes-3d', name: 'Cubos 3D Isométricos', category: 'Geométrico', description: 'Ilusão de cubos tridimensionais em malha isométrica.', defaultWebMm: 1.5, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'cairo-pentagons', name: 'Pentágonos do Cairo', category: 'Geométrico', description: 'Pavimentação pentagonal clássica de encaixe geométrico.', defaultWebMm: 1.6, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'rhombitrihex', name: 'Rombitrihexagonal', category: 'Geométrico', description: 'Mosaico arquimediano de hexágonos, quadrados e triângulos.', defaultWebMm: 1.6, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'rect-mosaic', name: 'Retângulos & Quadrados', category: 'Geométrico', description: 'Composição modular estilo Mondrian / Bauhaus.', defaultWebMm: 1.8, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'grid-lines', name: 'Grade Ortogonal', category: 'Geométrico', description: 'Malha fina de linhas perpendiculares para risco ou gravação.', defaultWebMm: 1.8, defaultZoomPct: 100, styleKind: 'lines' },

  // ==================== 2. JAPONÊS & CHINÊS (12) ====================
  { id: 'asanoha', name: 'Asanoha (Folha de Cânhamo)', category: 'Japonês & Chinês', description: 'Estrela hexagonal japonesa tradicional Kumiko.', defaultWebMm: 1.5, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'kumiko-hex', name: 'Kumiko Estrela Hex', category: 'Japonês & Chinês', description: 'Treliça artesanal japonesa de triângulos estrelados.', defaultWebMm: 1.4, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'seigaiha', name: 'Seigaiha (Ondas do Mar)', category: 'Japonês & Chinês', description: 'Arcos concêntricos japoneses representando o oceano.', defaultWebMm: 1.6, defaultZoomPct: 100, styleKind: 'lines' },
  { id: 'sayagata', name: 'Sayagata (Treliça Chave)', category: 'Japonês & Chinês', description: 'Meandro japonês contínuo de linhas entrelaçadas.', defaultWebMm: 1.8, defaultZoomPct: 100, styleKind: 'lines' },
  { id: 'tatewaku', name: 'Tatewaku (Vapor Ascendente)', category: 'Japonês & Chinês', description: 'Ondas verticais gêmeas tradicionais do Japão.', defaultWebMm: 1.8, defaultZoomPct: 100, styleKind: 'lines' },
  { id: 'shippo', name: 'Shippo (Sete Tesouros)', category: 'Japonês & Chinês', description: 'Círculos sobrepostos formando pétalas simétricas.', defaultWebMm: 1.6, defaultZoomPct: 100, styleKind: 'lines' },
  { id: 'kaku-asa', name: 'Kaku-Asa (Asanoha Quadrado)', category: 'Japonês & Chinês', description: 'Variação quadrada da folha de cânhamo japonesa.', defaultWebMm: 1.5, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'uroko', name: 'Uroko (Escamas Triangulares)', category: 'Japonês & Chinês', description: 'Triângulos sobrepostos representando escamas de dragão.', defaultWebMm: 1.6, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'chinese-window', name: 'Janela Chinesa (Lattice)', category: 'Japonês & Chinês', description: 'Grade arquitetônica oriental de molduras escalonadas.', defaultWebMm: 1.8, defaultZoomPct: 100, styleKind: 'lines' },
  { id: 'chinese-coin', name: 'Moedas Chinesas (Kikko)', category: 'Japonês & Chinês', description: 'Círculos vazados com quadrado central estilo moeda imperial.', defaultWebMm: 1.6, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'yagasuri', name: 'Yagasuri (Penas de Flecha)', category: 'Japonês & Chinês', description: 'Padrão tradicional de setas verticais alternadas.', defaultWebMm: 1.8, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'bamboo-weave', name: 'Trama de Bambu (Kagome)', category: 'Japonês & Chinês', description: 'Cestaria hexagonal Kagome de estrelas de seis pontas.', defaultWebMm: 1.5, defaultZoomPct: 100, styleKind: 'fill' },

  // ==================== 3. ISLÂMICO & ÉTNICO (10) ====================
  { id: 'moroccan-trellis', name: 'Treliça Marroquina', category: 'Islâmico & Étnico', description: 'Lanternas árabes vazadas para luminárias e biombos.', defaultWebMm: 1.8, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'alhambra-star', name: 'Estrela de Alhambra', category: 'Islâmico & Étnico', description: 'Estrelas de 8 pontas e cruzes islâmicas clássicas.', defaultWebMm: 1.6, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'islamic-rosette', name: 'Roseta Islâmica 12 Pontas', category: 'Islâmico & Étnico', description: 'Geometria sagrada girih com rosetas de 12 pétalas.', defaultWebMm: 1.5, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'zellige-arabesque', name: 'Zellige Arabesco', category: 'Islâmico & Étnico', description: 'Azulejaria marroquina de contornos entrelaçados.', defaultWebMm: 1.8, defaultZoomPct: 100, styleKind: 'lines' },
  { id: 'egyptian-lotus', name: 'Lótus Egípcio', category: 'Islâmico & Étnico', description: 'Arcos e flores de lótus inspirados na arte egípcia.', defaultWebMm: 1.7, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'aztec-steps', name: 'Degraus Astecas', category: 'Islâmico & Étnico', description: 'Padrão geométrico pré-colombiano em escada.', defaultWebMm: 1.8, defaultZoomPct: 100, styleKind: 'lines' },
  { id: 'african-weave', name: 'Trama Africana Kente', category: 'Islâmico & Étnico', description: 'Losangos e barras tribais de alto contraste.', defaultWebMm: 1.8, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'mexican-talavera', name: 'Talavera Mexicana', category: 'Islâmico & Étnico', description: 'Florões simétricos estilo azulejo artesanal.', defaultWebMm: 1.6, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'tribal-zigzag', name: 'Zigue-Zague Tribal', category: 'Islâmico & Étnico', description: 'Faixas tribais de pontas e losangos centrais.', defaultWebMm: 1.8, defaultZoomPct: 100, styleKind: 'lines' },
  { id: 'stained-glass', name: 'Vitral Gótico (Arcos)', category: 'Islâmico & Étnico', description: 'Arcos ogivais sobrepostos estilo vitral de catedral.', defaultWebMm: 1.8, defaultZoomPct: 100, styleKind: 'fill' },

  // ==================== 4. HEXÁGONOS & TRIÂNGULOS (6) ====================
  { id: 'hex-concentric', name: 'Hexágonos Concêntricos', category: 'Hexágonos & Triângulos', description: 'Anéis hexagonais aninhados para gravação ou risco.', defaultWebMm: 1.6, defaultZoomPct: 100, styleKind: 'lines' },
  { id: 'hex-interlocked', name: 'Hexágonos Entrelaçados', category: 'Hexágonos & Triângulos', description: 'Células hexagonais com recortes internos em Y.', defaultWebMm: 1.6, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'triangles-pinwheel', name: 'Catavento de Triângulos', category: 'Hexágonos & Triângulos', description: 'Triângulos rotacionados formando cata-ventos geométricos.', defaultWebMm: 1.6, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'triangles-mosaic', name: 'Mosaico Triangular', category: 'Hexágonos & Triângulos', description: 'Grade facetada low-poly de triângulos.', defaultWebMm: 1.5, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'sierpinski-mesh', name: 'Malha Fractal Triângulos', category: 'Hexágonos & Triângulos', description: 'Triângulos subdivididos em escala fractal.', defaultWebMm: 1.4, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'hex-stars', name: 'Estrelas Hexagonais', category: 'Hexágonos & Triângulos', description: 'Hexagramas de seis pontas em grade hexagonal.', defaultWebMm: 1.6, defaultZoomPct: 100, styleKind: 'fill' },

  // ==================== 5. CÍRCULOS & PONTOS (7) ====================
  { id: 'circles-concentric', name: 'Círculos Concêntricos', category: 'Círculos & Pontos', description: 'Alvos circulares perfeitos para gravação e decoração.', defaultWebMm: 1.8, defaultZoomPct: 100, styleKind: 'lines' },
  { id: 'double-bubble', name: 'Bolhas Duplas', category: 'Círculos & Pontos', description: 'Círculos grandes intercalados com pontos menores.', defaultWebMm: 2.0, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'semicircles', name: 'Semicírculos Bauhaus', category: 'Círculos & Pontos', description: 'Meias-luas geométricas em fileiras alternadas.', defaultWebMm: 2.0, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'circles-diamonds', name: 'Círculos & Losangos', category: 'Círculos & Pontos', description: 'Combinação de discos e diamantes intercalados.', defaultWebMm: 1.8, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'circles-squares', name: 'Círculos & Quadrados', category: 'Círculos & Pontos', description: 'Grade retrô dos anos 70 com discos e quadrados.', defaultWebMm: 1.8, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'almond-eyes', name: 'Olhos / Amêndoas', category: 'Círculos & Pontos', description: 'Formas amendoadas elegantes em malha vertical.', defaultWebMm: 1.8, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'polka-grid', name: 'Poá Reto (Polka Grid)', category: 'Círculos & Pontos', description: 'Furos circulares em matriz ortogonal regular.', defaultWebMm: 2.2, defaultZoomPct: 100, styleKind: 'fill' },

  // ==================== 6. ONDAS & ESCAMAS (7) ====================
  { id: 'waves-smooth', name: 'Ondas Suaves', category: 'Ondas & Escamas', description: 'Linhas senoidais paralelas contínuas.', defaultWebMm: 2.0, defaultZoomPct: 100, styleKind: 'lines' },
  { id: 'waves-double', name: 'Ondas Duplas', category: 'Ondas & Escamas', description: 'Pares de ondas fluindo em paralelo.', defaultWebMm: 1.8, defaultZoomPct: 100, styleKind: 'lines' },
  { id: 'waves-ripple', name: 'Ondulação Vertical', category: 'Ondas & Escamas', description: 'Cortinas onduladas com efeito óptico de movimento.', defaultWebMm: 1.8, defaultZoomPct: 100, styleKind: 'lines' },
  { id: 'scales-classic', name: 'Escamas de Peixe', category: 'Ondas & Escamas', description: 'Escamas arredondadas vazadas ou gravadas.', defaultWebMm: 1.8, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'scales-layered', name: 'Escamas em Camadas', category: 'Ondas & Escamas', description: 'Arcos duplos estilo escama de sereia.', defaultWebMm: 1.6, defaultZoomPct: 100, styleKind: 'lines' },
  { id: 'serpentine-flow', name: 'Fluxo Serpentino', category: 'Ondas & Escamas', description: 'Curvas orgânicas contrapostas formando bolhas fluidas.', defaultWebMm: 1.8, defaultZoomPct: 100, styleKind: 'lines' },
  { id: 'zebra-organic', name: 'Listras Orgânicas (Zebra)', category: 'Ondas & Escamas', description: 'Faixas ondulantes naturais com variação de fase.', defaultWebMm: 2.0, defaultZoomPct: 100, styleKind: 'lines' },

  // ==================== 7. LINHAS & TÊXTIL (9) ====================
  { id: 'stripes', name: 'Listras Paralelas', category: 'Linhas & Têxtil', description: 'Linhas limpas paralelas para gravação, risco ou veneziana.', defaultWebMm: 2.2, defaultZoomPct: 100, styleKind: 'lines' },
  { id: 'chevron', name: 'Chevron Clássico', category: 'Linhas & Têxtil', description: 'Zigue-zague contínuo super versátil em caixas e placas.', defaultWebMm: 2.0, defaultZoomPct: 100, styleKind: 'lines' },
  { id: 'chevron-double', name: 'Chevron Duplo', category: 'Linhas & Têxtil', description: 'Espinha dupla de alto impacto visual.', defaultWebMm: 1.8, defaultZoomPct: 100, styleKind: 'lines' },
  { id: 'herringbone', name: 'Espinha de Peixe', category: 'Linhas & Têxtil', description: 'Parquet clássico de madeira em ângulo de 90°.', defaultWebMm: 1.8, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'basketweave', name: 'Cestaria (Basketweave)', category: 'Linhas & Têxtil', description: 'Trama alternada de pares horizontais e verticais.', defaultWebMm: 1.8, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'argyle', name: 'Argyle (Xadrez Escocês)', category: 'Linhas & Têxtil', description: 'Losangos clássicos cruzados por pespontos diagonais.', defaultWebMm: 1.8, defaultZoomPct: 100, styleKind: 'lines' },
  { id: 'plaid-tartan', name: 'Xadrez Tartan (Plaid)', category: 'Linhas & Têxtil', description: 'Faixas têxteis cruzadas para gravação em madeira e couro.', defaultWebMm: 1.8, defaultZoomPct: 100, styleKind: 'lines' },
  { id: 'greek-key', name: 'Chave Grega (Meandro)', category: 'Linhas & Têxtil', description: 'Friso grego clássico em espiral retangular.', defaultWebMm: 1.6, defaultZoomPct: 100, styleKind: 'lines' },
  { id: 'labyrinth', name: 'Labirinto Geométrico', category: 'Linhas & Têxtil', description: 'Caminhos labirínticos contínuos em ângulo reto.', defaultWebMm: 1.6, defaultZoomPct: 100, styleKind: 'lines' },

  // ==================== 8. DOBRADIÇAS FLEXÍVEIS / LIVING HINGES (4) ====================
  { id: 'living-hinge-linear', name: 'Living Hinge Linear', category: 'Dobradiças Flexíveis', description: 'Cortes alternados para dobrar MDF/compensado em curva suave.', defaultWebMm: 2.2, defaultZoomPct: 100, styleKind: 'lines' },
  { id: 'living-hinge-wave', name: 'Living Hinge Ondulado', category: 'Dobradiças Flexíveis', description: 'Fendas senoidais flexíveis com distribuição de tensão.', defaultWebMm: 2.2, defaultZoomPct: 100, styleKind: 'lines' },
  { id: 'living-hinge-diamond', name: 'Living Hinge Diamante', category: 'Dobradiças Flexíveis', description: 'Cortes em losango para dobra biaxial e luminárias curvas.', defaultWebMm: 2.0, defaultZoomPct: 100, styleKind: 'lines' },
  { id: 'living-hinge-lattice', name: 'Living Hinge Treliça', category: 'Dobradiças Flexíveis', description: 'Fendas intercaladas de alta flexibilidade para capas de caderno.', defaultWebMm: 2.0, defaultZoomPct: 100, styleKind: 'lines' },

  // ==================== 9. RADIAL & ORGÂNICO (8) ====================
  { id: 'voronoi', name: 'Voronoi Celular', category: 'Radial & Orgânico', description: 'Células orgânicas estilo esponja/folha — sucesso em luminárias.', defaultWebMm: 1.8, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'delaunay', name: 'Triangulação Orgânica', category: 'Radial & Orgânico', description: 'Malha low-poly irregular inspirada em triangulação Delaunay.', defaultWebMm: 1.5, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'concentric-rings', name: 'Anéis Concêntricos (Alvo)', category: 'Radial & Orgânico', description: 'Círculos irradiando do centro da peça.', defaultWebMm: 2.0, defaultZoomPct: 100, styleKind: 'lines' },
  { id: 'hex-rings', name: 'Anéis Hexagonais Radiais', category: 'Radial & Orgânico', description: 'Hexágonos crescentes a partir do centro.', defaultWebMm: 2.0, defaultZoomPct: 100, styleKind: 'lines' },
  { id: 'sunburst', name: 'Raios Solares (Sunburst)', category: 'Radial & Orgânico', description: 'Raios radiantes do centro — ideal para relógios e mandalas.', defaultWebMm: 2.0, defaultZoomPct: 100, styleKind: 'lines' },
  { id: 'spiral', name: 'Espiral de Arquimedes', category: 'Radial & Orgânico', description: 'Espiral contínua centrada na peça.', defaultWebMm: 2.0, defaultZoomPct: 100, styleKind: 'lines' },
  { id: 'sunflower-fibonacci', name: 'Girassol Fibonacci', category: 'Radial & Orgânico', description: 'Sementes dispostas em ângulo áureo (137.5°) do centro.', defaultWebMm: 1.8, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'wood-grain', name: 'Veios de Madeira', category: 'Radial & Orgânico', description: 'Linhas orgânicas simulando nós e fibras naturais.', defaultWebMm: 2.0, defaultZoomPct: 100, styleKind: 'lines' },

  // ==================== 10. FOLHAS, FLORES & ESTRELAS (7) ====================
  { id: 'petals', name: 'Pétalas (4 Pontas)', category: 'Folhas, Flores & Estrelas', description: 'Flores de quatro pétalas delicadas para caixas de presente.', defaultWebMm: 1.8, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'flower-6', name: 'Flor 6 Pétalas', category: 'Folhas, Flores & Estrelas', description: 'Rosetas florais de seis pétalas em grade hexagonal.', defaultWebMm: 1.7, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'botanical-leaves', name: 'Folhas Botânicas', category: 'Folhas, Flores & Estrelas', description: 'Folhas em espinha de peixe para gravação ou vazado.', defaultWebMm: 1.8, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'ginkgo-fan', name: 'Leques de Ginkgo', category: 'Folhas, Flores & Estrelas', description: 'Folhas japonesas de ginkgo biloba em fileiras.', defaultWebMm: 1.7, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'quatrefoil', name: 'Trevo Quatrefoil', category: 'Folhas, Flores & Estrelas', description: 'Recorte arquitetônico clássico de quatro lóbulos.', defaultWebMm: 1.8, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'stars-8', name: 'Estrelas 8 Pontas', category: 'Folhas, Flores & Estrelas', description: 'Estrelas octogonais de brilho intenso.', defaultWebMm: 1.8, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'ogee', name: 'Ogee Clássico', category: 'Folhas, Flores & Estrelas', description: 'Curvas em cebola simétricas de alto padrão decorativo.', defaultWebMm: 1.8, defaultZoomPct: 100, styleKind: 'fill' },

  // ==================== 11. DATAS & ESPECIAIS (6) ====================
  { id: 'jigsaw-puzzle', name: 'Quebra-Cabeça (Jigsaw)', category: 'Datas & Especiais', description: 'Grade de corte de quebra-cabeça com encaixes reais.', defaultWebMm: 1.6, defaultZoomPct: 100, styleKind: 'lines' },
  { id: 'hearts', name: 'Corações (Romântico)', category: 'Datas & Especiais', description: 'Corações vazados para Dia dos Namorados e Dia das Mães.', defaultWebMm: 2.0, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'christmas-trees', name: 'Árvores de Natal', category: 'Datas & Especiais', description: 'Pinheiros estilizados para embalagens e enfeites natalinos.', defaultWebMm: 2.0, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'snowflakes', name: 'Flocos de Neve', category: 'Datas & Especiais', description: 'Cristais de 6 pontas para enfeites e luminárias de Natal.', defaultWebMm: 1.6, defaultZoomPct: 100, styleKind: 'lines' },
  { id: 'halloween-bats', name: 'Morcegos (Halloween)', category: 'Datas & Especiais', description: 'Silhuetas de morcegos para decoração temática.', defaultWebMm: 2.0, defaultZoomPct: 100, styleKind: 'fill' },
  { id: 'hilbert-curve', name: 'Curva de Hilbert', category: 'Datas & Especiais', description: 'Traço matemático contínuo que preenche o plano sem cruzar.', defaultWebMm: 1.6, defaultZoomPct: 100, styleKind: 'lines' },
];

export const DEFAULT_PATTERN_CONFIG: PatternOverlayConfig = {
  enabled: false,
  patternId: 'asanoha',
  targetPanelIds: ['panel-lid'],
  zoomPct: 100,
  angleDeg: 0,
  role: 'cut',
  webMm: 1.6,
  marginMm: 10,
};

// ============================================================================
// Geometry Primitives & Deterministic Helpers
// ============================================================================

function closePoly(pts: Point2D[]): RawPatternShape {
  if (pts.length < 3) return { points: pts, closed: false };
  return { points: [...pts, { ...pts[0] }], closed: true };
}

function openLine(pts: Point2D[]): RawPatternShape {
  return { points: pts, closed: false };
}

function makeRegularPolygon(
  cx: number,
  cy: number,
  radius: number,
  sides: number,
  startAngleRad = 0
): RawPatternShape {
  const pts: Point2D[] = [];
  for (let i = 0; i <= sides; i++) {
    const a = startAngleRad + (i * Math.PI * 2) / sides;
    pts.push({ x: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius });
  }
  return { points: pts, closed: true };
}

function makeRoundedRect(
  cx: number,
  cy: number,
  w: number,
  h: number,
  r: number
): RawPatternShape {
  const hw = w / 2;
  const hh = h / 2;
  const cr = Math.min(r, hw * 0.9, hh * 0.9);
  const pts: Point2D[] = [];
  const corners = [
    { x: cx + hw - cr, y: cy - hh + cr, a0: -Math.PI / 2, a1: 0 },
    { x: cx + hw - cr, y: cy + hh - cr, a0: 0, a1: Math.PI / 2 },
    { x: cx - hw + cr, y: cy + hh - cr, a0: Math.PI / 2, a1: Math.PI },
    { x: cx - hw + cr, y: cy - hh + cr, a0: Math.PI, a1: Math.PI * 1.5 },
  ];
  for (const c of corners) {
    const steps = 4;
    for (let s = 0; s <= steps; s++) {
      const a = c.a0 + ((c.a1 - c.a0) * s) / steps;
      pts.push({ x: c.x + Math.cos(a) * cr, y: c.y + Math.sin(a) * cr });
    }
  }
  pts.push({ ...pts[0] });
  return { points: pts, closed: true };
}

function makeStar(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  pointsCount = 5,
  startAngle = -Math.PI / 2
): RawPatternShape {
  const pts: Point2D[] = [];
  for (let i = 0; i <= pointsCount * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = startAngle + (i * Math.PI) / pointsCount;
    pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
  }
  return { points: pts, closed: true };
}

function makeCross(cx: number, cy: number, halfSpan: number, armHalf: number): RawPatternShape {
  const pts: Point2D[] = [
    { x: cx - armHalf, y: cy - halfSpan },
    { x: cx + armHalf, y: cy - halfSpan },
    { x: cx + armHalf, y: cy - armHalf },
    { x: cx + halfSpan, y: cy - armHalf },
    { x: cx + halfSpan, y: cy + armHalf },
    { x: cx + armHalf, y: cy + armHalf },
    { x: cx + armHalf, y: cy + halfSpan },
    { x: cx - armHalf, y: cy + halfSpan },
    { x: cx - armHalf, y: cy + armHalf },
    { x: cx - halfSpan, y: cy + armHalf },
    { x: cx - halfSpan, y: cy - armHalf },
    { x: cx - armHalf, y: cy - armHalf },
  ];
  return closePoly(pts);
}

function makeArcPoints(
  cx: number,
  cy: number,
  r: number,
  a0: number,
  a1: number,
  segs = 12
): Point2D[] {
  const pts: Point2D[] = [];
  for (let i = 0; i <= segs; i++) {
    const a = a0 + ((a1 - a0) * i) / segs;
    pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
  }
  return pts;
}

function makeHeart(cx: number, cy: number, r: number): RawPatternShape {
  const pts: Point2D[] = [];
  const steps = 20;
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    const x = 16 * Math.pow(Math.sin(t), 3);
    const y = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
    pts.push({ x: cx + (x / 17) * r, y: cy + (y / 17) * r });
  }
  return { points: pts, closed: true };
}

function insetTriangle(p0: Point2D, p1: Point2D, p2: Point2D, insetRatio: number): RawPatternShape {
  const cx = (p0.x + p1.x + p2.x) / 3;
  const cy = (p0.y + p1.y + p2.y) / 3;
  const k = Math.max(0.15, Math.min(0.95, insetRatio));
  const q0 = { x: cx + (p0.x - cx) * k, y: cy + (p0.y - cy) * k };
  const q1 = { x: cx + (p1.x - cx) * k, y: cy + (p1.y - cy) * k };
  const q2 = { x: cx + (p2.x - cx) * k, y: cy + (p2.y - cy) * k };
  return closePoly([q0, q1, q2]);
}

function insetPoly(pts: Point2D[], scale: number): RawPatternShape {
  let cx = 0;
  let cy = 0;
  for (const p of pts) {
    cx += p.x;
    cy += p.y;
  }
  cx /= pts.length;
  cy /= pts.length;
  const k = Math.max(0.15, Math.min(0.96, scale));
  return closePoly(pts.map((p) => ({ x: cx + (p.x - cx) * k, y: cy + (p.y - cy) * k })));
}

function hash2D(ix: number, iy: number, seed = 0): number {
  const n = Math.sin(ix * 127.1 + iy * 311.7 + seed * 74.7) * 43758.5453;
  return n - Math.floor(n);
}

// Clip a convex polygon against a half-plane a*x + b*y <= c (used by Voronoi)
function clipHalfPlane(poly: Point2D[], a: number, b: number, c: number): Point2D[] {
  if (poly.length === 0) return [];
  const out: Point2D[] = [];
  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i];
    const prev = poly[(i + poly.length - 1) % poly.length];
    const dc = a * cur.x + b * cur.y - c;
    const dp = a * prev.x + b * prev.y - c;
    const curIn = dc <= 1e-6;
    const prevIn = dp <= 1e-6;
    if (curIn !== prevIn) {
      const denom = dp - dc;
      const t = Math.abs(denom) > 1e-9 ? dp / denom : 0.5;
      out.push({ x: prev.x + t * (cur.x - prev.x), y: prev.y + t * (cur.y - prev.y) });
    }
    if (curIn) out.push(cur);
  }
  return out;
}

// ============================================================================
// Clipping Utilities (Closed Polygon + Open Polyline)
// ============================================================================

function clipPolygonToRect(
  poly: Point2D[],
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): Point2D[] {
  let output = poly.slice(0, poly.length > 1 && poly[0].x === poly[poly.length - 1].x && poly[0].y === poly[poly.length - 1].y ? -1 : poly.length);
  const edges: Array<{
    inside: (p: Point2D) => boolean;
    intersect: (a: Point2D, b: Point2D) => Point2D;
  }> = [
    {
      inside: (p) => p.x >= minX,
      intersect: (a, b) => ({ x: minX, y: a.y + ((b.y - a.y) * (minX - a.x)) / ((b.x - a.x) || 1e-9) }),
    },
    {
      inside: (p) => p.x <= maxX,
      intersect: (a, b) => ({ x: maxX, y: a.y + ((b.y - a.y) * (maxX - a.x)) / ((b.x - a.x) || 1e-9) }),
    },
    {
      inside: (p) => p.y >= minY,
      intersect: (a, b) => ({ x: a.x + ((b.x - a.x) * (minY - a.y)) / ((b.y - a.y) || 1e-9), y: minY }),
    },
    {
      inside: (p) => p.y <= maxY,
      intersect: (a, b) => ({ x: a.x + ((b.x - a.x) * (maxY - a.y)) / ((b.y - a.y) || 1e-9), y: maxY }),
    },
  ];

  for (const edge of edges) {
    const input = output;
    output = [];
    if (input.length === 0) break;
    let prev = input[input.length - 1];
    for (const curr of input) {
      const currIn = edge.inside(curr);
      const prevIn = edge.inside(prev);
      if (currIn) {
        if (!prevIn) output.push(edge.intersect(prev, curr));
        output.push(curr);
      } else if (prevIn) {
        output.push(edge.intersect(prev, curr));
      }
      prev = curr;
    }
  }

  if (output.length < 3) return [];
  return [...output, { ...output[0] }];
}

function clipSegmentLiangBarsky(
  p0: Point2D,
  p1: Point2D,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): [Point2D, Point2D] | null {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  let t0 = 0;
  let t1 = 1;
  const checks: Array<[number, number]> = [
    [-dx, p0.x - minX],
    [dx, maxX - p0.x],
    [-dy, p0.y - minY],
    [dy, maxY - p0.y],
  ];
  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-9) {
      if (q < 0) return null;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return null;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return null;
        if (r < t1) t1 = r;
      }
    }
  }
  return [
    { x: p0.x + t0 * dx, y: p0.y + t0 * dy },
    { x: p0.x + t1 * dx, y: p0.y + t1 * dy },
  ];
}

function clipPolylineToRect(
  pts: Point2D[],
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): Point2D[][] {
  const chains: Point2D[][] = [];
  let current: Point2D[] = [];

  for (let i = 0; i < pts.length - 1; i++) {
    const seg = clipSegmentLiangBarsky(pts[i], pts[i + 1], minX, minY, maxX, maxY);
    if (!seg) {
      if (current.length >= 2) chains.push(current);
      current = [];
      continue;
    }
    const [a, b] = seg;
    if (Math.hypot(b.x - a.x, b.y - a.y) < 0.08) continue;
    if (current.length === 0) {
      current = [a, b];
    } else {
      const last = current[current.length - 1];
      if (Math.hypot(last.x - a.x, last.y - a.y) < 0.05) {
        current.push(b);
      } else {
        chains.push(current);
        current = [a, b];
      }
    }
  }
  if (current.length >= 2) chains.push(current);
  return chains;
}

function polygonArea(pts: Point2D[]): number {
  let area = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    area += pts[i].x * pts[i + 1].y - pts[i + 1].x * pts[i].y;
  }
  return Math.abs(area) / 2;
}

function rotatePoint(pt: Point2D, cx: number, cy: number, rad: number): Point2D {
  if (Math.abs(rad) < 1e-6) return pt;
  const dx = pt.x - cx;
  const dy = pt.y - cy;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return { x: cx + dx * c - dy * s, y: cy + dx * s + dy * c };
}

// ============================================================================
// Master Procedural Pattern Generator (84 Laser-Ready Vector Patterns)
// ============================================================================

function generateRawPatternShapes(
  patternId: string,
  spanW: number,
  spanH: number,
  scale: number,
  webMm: number
): RawPatternShape[] {
  const shapes: RawPatternShape[] = [];
  const halfW = spanW / 2;
  const halfH = spanH / 2;
  const web = Math.max(0.7, Math.min(6, webMm));
  const insetRatio = Math.max(0.42, Math.min(0.92, 1 - web / (12 * scale)));

  switch (patternId) {
    // -------------------- 1. GEOMÉTRICO --------------------
    case 'dots': {
      const pitch = 14 * scale;
      const r = Math.max(1.5, pitch * 0.42 - web * 0.5);
      const rowH = pitch * 0.866;
      const rows = Math.ceil(spanH / rowH) + 2;
      const cols = Math.ceil(spanW / pitch) + 2;
      for (let row = -Math.ceil(rows / 2); row <= Math.ceil(rows / 2); row++) {
        const xOff = Math.abs(row) % 2 === 1 ? pitch * 0.5 : 0;
        for (let col = -Math.ceil(cols / 2); col <= Math.ceil(cols / 2); col++) {
          shapes.push(makeRegularPolygon(col * pitch + xOff, row * rowH, r, 16));
        }
      }
      break;
    }

    case 'honeycomb': {
      const r = 8.5 * scale;
      const cellR = Math.max(2, r - web * 0.55);
      const dx = r * 1.5;
      const dy = r * Math.sqrt(3);
      const cols = Math.ceil(spanW / dx) + 2;
      const rows = Math.ceil(spanH / dy) + 2;
      for (let col = -Math.ceil(cols / 2); col <= Math.ceil(cols / 2); col++) {
        const yOff = Math.abs(col) % 2 === 1 ? dy * 0.5 : 0;
        for (let row = -Math.ceil(rows / 2); row <= Math.ceil(rows / 2); row++) {
          shapes.push(makeRegularPolygon(col * dx, row * dy + yOff, cellR, 6, 0));
        }
      }
      break;
    }

    case 'squares': {
      const pitch = 15 * scale;
      const size = Math.max(2.5, pitch - web);
      const cols = Math.ceil(spanW / pitch) + 2;
      const rows = Math.ceil(spanH / pitch) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          shapes.push(makeRoundedRect(c * pitch, r * pitch, size, size, size * 0.22));
        }
      }
      break;
    }

    case 'diamonds': {
      const dx = 16 * scale;
      const dy = 22 * scale;
      const rx = Math.max(2, dx * 0.48 - web * 0.65);
      const ry = Math.max(2.5, dy * 0.48 - web * 0.65);
      const cols = Math.ceil(spanW / dx) + 2;
      const rows = Math.ceil(spanH / (dy * 0.5)) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        const xOff = Math.abs(r) % 2 === 1 ? dx * 0.5 : 0;
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          const cx = c * dx + xOff;
          const cy = r * (dy * 0.5);
          shapes.push(closePoly([
            { x: cx, y: cy - ry },
            { x: cx + rx, y: cy },
            { x: cx, y: cy + ry },
            { x: cx - rx, y: cy },
          ]));
        }
      }
      break;
    }

    case 'triangles': {
      const side = 16 * scale;
      const h = (side * Math.sqrt(3)) / 2;
      const cols = Math.ceil(spanW / (side * 0.5)) + 3;
      const rows = Math.ceil(spanH / h) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          const up = (r + c) % 2 === 0;
          const bx = c * (side * 0.5);
          const by = r * h;
          const p0 = up ? { x: bx, y: by - h / 2 } : { x: bx - side / 2, y: by - h / 2 };
          const p1 = up ? { x: bx + side / 2, y: by + h / 2 } : { x: bx + side / 2, y: by - h / 2 };
          const p2 = up ? { x: bx - side / 2, y: by + h / 2 } : { x: bx, y: by + h / 2 };
          shapes.push(insetTriangle(p0, p1, p2, insetRatio));
        }
      }
      break;
    }

    case 'slots': {
      const pitchX = 24 * scale;
      const pitchY = 9.5 * scale;
      const w = Math.max(4, pitchX - web * 1.4);
      const h = Math.max(2.2, pitchY - web);
      const cols = Math.ceil(spanW / pitchX) + 2;
      const rows = Math.ceil(spanH / pitchY) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        const xOff = Math.abs(r) % 2 === 1 ? pitchX * 0.5 : 0;
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          shapes.push(makeRoundedRect(c * pitchX + xOff, r * pitchY, w, h, h * 0.48));
        }
      }
      break;
    }

    case 'bricks': {
      const pitchX = 24 * scale;
      const pitchY = 12 * scale;
      const w = Math.max(4, pitchX - web);
      const h = Math.max(2.5, pitchY - web);
      const cols = Math.ceil(spanW / pitchX) + 2;
      const rows = Math.ceil(spanH / pitchY) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        const xOff = Math.abs(r) % 2 === 1 ? pitchX * 0.5 : 0;
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          shapes.push(makeRoundedRect(c * pitchX + xOff, r * pitchY, w, h, 0.8));
        }
      }
      break;
    }

    case 'crosses': {
      const pitch = 17 * scale;
      const span = Math.max(3, pitch * 0.44 - web * 0.4);
      const arm = span * 0.36;
      const cols = Math.ceil(spanW / pitch) + 2;
      const rows = Math.ceil(spanH / pitch) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        const xOff = Math.abs(r) % 2 === 1 ? pitch * 0.5 : 0;
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          shapes.push(makeCross(c * pitch + xOff, r * pitch, span, arm));
        }
      }
      break;
    }

    case 'stars': {
      const pitch = 20 * scale;
      const outerR = Math.max(3.5, pitch * 0.46 - web * 0.45);
      const cols = Math.ceil(spanW / pitch) + 2;
      const rows = Math.ceil(spanH / (pitch * 0.85)) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        const xOff = Math.abs(r) % 2 === 1 ? pitch * 0.5 : 0;
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          shapes.push(makeStar(c * pitch + xOff, r * pitch * 0.85, outerR, outerR * 0.42, 5));
        }
      }
      break;
    }

    case 'octagons-squares': {
      const pitch = 20 * scale;
      const octR = Math.max(3, pitch * 0.52 - web * 0.5);
      const sqR = Math.max(1.8, pitch * 0.21 - web * 0.35);
      const cols = Math.ceil(spanW / pitch) + 2;
      const rows = Math.ceil(spanH / pitch) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          const cx = c * pitch;
          const cy = r * pitch;
          shapes.push(makeRegularPolygon(cx, cy, octR, 8, Math.PI / 8));
          shapes.push(makeRegularPolygon(cx + pitch / 2, cy + pitch / 2, sqR, 4, 0));
        }
      }
      break;
    }

    case 'checkerboard': {
      const pitch = 12 * scale;
      const sz = Math.max(2, pitch - web * 0.65);
      const cols = Math.ceil(spanW / pitch) + 2;
      const rows = Math.ceil(spanH / pitch) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          if ((r + c) % 2 === 0) {
            shapes.push(makeRoundedRect(c * pitch, r * pitch, sz, sz, 0.5));
          }
        }
      }
      break;
    }

    case 'cubes-3d': {
      const r = 11 * scale;
      const dx = r * Math.sqrt(3);
      const dy = r * 1.5;
      const cols = Math.ceil(spanW / dx) + 2;
      const rows = Math.ceil(spanH / dy) + 2;
      for (let row = -Math.ceil(rows / 2); row <= Math.ceil(rows / 2); row++) {
        const xOff = Math.abs(row) % 2 === 1 ? dx * 0.5 : 0;
        for (let col = -Math.ceil(cols / 2); col <= Math.ceil(cols / 2); col++) {
          const cx = col * dx + xOff;
          const cy = row * dy;
          const center = { x: cx, y: cy };
          const v = Array.from({ length: 6 }, (_, i) => {
            const a = -Math.PI / 2 + (i * Math.PI) / 3;
            return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r };
          });
          // 3 rhombus faces of an isometric cube
          shapes.push(insetPoly([center, v[5], v[0], v[1]], insetRatio));
          shapes.push(insetPoly([center, v[1], v[2], v[3]], insetRatio));
          shapes.push(insetPoly([center, v[3], v[4], v[5]], insetRatio));
        }
      }
      break;
    }

    case 'cairo-pentagons': {
      const cell = 24 * scale;
      const k = 0.28;
      const cols = Math.ceil(spanW / cell) + 2;
      const rows = Math.ceil(spanH / cell) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          const x0 = c * cell;
          const y0 = r * cell;
          const midX = x0 + cell / 2;
          const midY = y0 + cell / 2;
          const d = cell * k;
          // 4 Cairo pentagons inside one periodic cell
          shapes.push(insetPoly([
            { x: x0, y: y0 },
            { x: midX - d * 0.5, y: y0 + d * 0.5 },
            { x: midX + d * 0.5, y: y0 + d * 0.5 },
            { x: x0 + cell, y: y0 },
            { x: midX, y: midY - d * 0.5 },
          ], insetRatio));
          shapes.push(insetPoly([
            { x: x0 + cell, y: y0 },
            { x: x0 + cell - d * 0.5, y: midY - d * 0.5 },
            { x: x0 + cell - d * 0.5, y: midY + d * 0.5 },
            { x: x0 + cell, y: y0 + cell },
            { x: midX + d * 0.5, y: midY },
          ], insetRatio));
          shapes.push(insetPoly([
            { x: x0 + cell, y: y0 + cell },
            { x: midX + d * 0.5, y: y0 + cell - d * 0.5 },
            { x: midX - d * 0.5, y: y0 + cell - d * 0.5 },
            { x: x0, y: y0 + cell },
            { x: midX, y: midY + d * 0.5 },
          ], insetRatio));
          shapes.push(insetPoly([
            { x: x0, y: y0 + cell },
            { x: x0 + d * 0.5, y: midY + d * 0.5 },
            { x: x0 + d * 0.5, y: midY - d * 0.5 },
            { x: x0, y: y0 },
            { x: midX - d * 0.5, y: midY },
          ], insetRatio));
        }
      }
      break;
    }

    case 'rhombitrihex': {
      const pitch = 24 * scale;
      const dy = pitch * 0.866;
      const cols = Math.ceil(spanW / pitch) + 2;
      const rows = Math.ceil(spanH / dy) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        const xOff = Math.abs(r) % 2 === 1 ? pitch * 0.5 : 0;
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          const cx = c * pitch + xOff;
          const cy = r * dy;
          shapes.push(makeRegularPolygon(cx, cy, Math.max(2.5, pitch * 0.27 - web * 0.35), 6, 0));
          for (let i = 0; i < 6; i++) {
            const a = (i * Math.PI) / 3 + Math.PI / 6;
            const sx = cx + Math.cos(a) * pitch * 0.45;
            const sy = cy + Math.sin(a) * pitch * 0.45;
            shapes.push(makeRegularPolygon(sx, sy, Math.max(1.5, pitch * 0.13 - web * 0.25), 4, a + Math.PI / 4));
          }
        }
      }
      break;
    }

    case 'rect-mosaic': {
      const u = 10 * scale;
      const cell = u * 3;
      const cols = Math.ceil(spanW / cell) + 2;
      const rows = Math.ceil(spanH / cell) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          const x = c * cell;
          const y = r * cell;
          shapes.push(makeRoundedRect(x + u, y + u * 0.5, u * 2 - web, u - web, 0.7));
          shapes.push(makeRoundedRect(x + u * 2.5, y + u, u - web, u * 2 - web, 0.7));
          shapes.push(makeRoundedRect(x + u * 0.5, y + u * 2, u - web, u * 2 - web, 0.7));
          shapes.push(makeRoundedRect(x + u * 2, y + u * 2.5, u * 2 - web, u - web, 0.7));
          shapes.push(makeRoundedRect(x + u * 1.5, y + u * 1.5, u - web, u - web, 0.7));
        }
      }
      break;
    }

    case 'grid-lines': {
      const pitch = 10 * scale;
      const cols = Math.ceil(spanW / pitch) + 2;
      const rows = Math.ceil(spanH / pitch) + 2;
      for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
        shapes.push(openLine([{ x: c * pitch, y: -halfH }, { x: c * pitch, y: halfH }]));
      }
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        shapes.push(openLine([{ x: -halfW, y: r * pitch }, { x: halfW, y: r * pitch }]));
      }
      break;
    }

    // -------------------- 2. JAPONÊS & CHINÊS --------------------
    case 'asanoha': {
      const r = 13 * scale;
      const dx = r * 1.5;
      const dy = r * Math.sqrt(3);
      const cols = Math.ceil(spanW / dx) + 2;
      const rows = Math.ceil(spanH / dy) + 2;
      for (let col = -Math.ceil(cols / 2); col <= Math.ceil(cols / 2); col++) {
        const yOff = Math.abs(col) % 2 === 1 ? dy * 0.5 : 0;
        for (let row = -Math.ceil(rows / 2); row <= Math.ceil(rows / 2); row++) {
          const cx = col * dx;
          const cy = row * dy + yOff;
          const center = { x: cx, y: cy };
          for (let i = 0; i < 6; i++) {
            const a1 = (i * Math.PI) / 3;
            const a2 = ((i + 1) * Math.PI) / 3;
            const p1 = { x: cx + Math.cos(a1) * r, y: cy + Math.sin(a1) * r };
            const p2 = { x: cx + Math.cos(a2) * r, y: cy + Math.sin(a2) * r };
            const mid = { x: (center.x + p1.x + p2.x) / 3, y: (center.y + p1.y + p2.y) / 3 };
            shapes.push(insetTriangle(center, p1, mid, insetRatio));
            shapes.push(insetTriangle(center, mid, p2, insetRatio));
            shapes.push(insetTriangle(mid, p1, p2, insetRatio));
          }
        }
      }
      break;
    }

    case 'kumiko-hex': {
      const r = 13 * scale;
      const dx = r * 1.5;
      const dy = r * Math.sqrt(3);
      const cols = Math.ceil(spanW / dx) + 2;
      const rows = Math.ceil(spanH / dy) + 2;
      for (let col = -Math.ceil(cols / 2); col <= Math.ceil(cols / 2); col++) {
        const yOff = Math.abs(col) % 2 === 1 ? dy * 0.5 : 0;
        for (let row = -Math.ceil(rows / 2); row <= Math.ceil(rows / 2); row++) {
          const cx = col * dx;
          const cy = row * dy + yOff;
          const center = { x: cx, y: cy };
          for (let i = 0; i < 6; i++) {
            const a1 = (i * Math.PI) / 3;
            const a2 = ((i + 1) * Math.PI) / 3;
            const p1 = { x: cx + Math.cos(a1) * r, y: cy + Math.sin(a1) * r };
            const p2 = { x: cx + Math.cos(a2) * r, y: cy + Math.sin(a2) * r };
            const m1 = { x: cx + Math.cos(a1) * r * 0.5, y: cy + Math.sin(a1) * r * 0.5 };
            const m2 = { x: cx + Math.cos(a2) * r * 0.5, y: cy + Math.sin(a2) * r * 0.5 };
            shapes.push(insetTriangle(center, m1, m2, insetRatio));
            shapes.push(insetPoly([m1, p1, p2, m2], insetRatio));
          }
        }
      }
      break;
    }

    case 'seigaiha': {
      const r = 13 * scale;
      const dx = r * 2;
      const dy = r * 0.65;
      const cols = Math.ceil(spanW / dx) + 2;
      const rows = Math.ceil(spanH / dy) + 2;
      for (let row = -Math.ceil(rows / 2); row <= Math.ceil(rows / 2); row++) {
        const xOff = Math.abs(row) % 2 === 1 ? r : 0;
        for (let col = -Math.ceil(cols / 2); col <= Math.ceil(cols / 2); col++) {
          const cx = col * dx + xOff;
          const cy = row * dy;
          for (const frac of [0.96, 0.72, 0.48, 0.24]) {
            shapes.push(openLine(makeArcPoints(cx, cy, r * frac, Math.PI, Math.PI * 2, 14)));
          }
        }
      }
      break;
    }

    case 'sayagata': {
      const u = 6 * scale;
      const cell = u * 4;
      const cols = Math.ceil(spanW / cell) + 2;
      const rows = Math.ceil(spanH / cell) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          const ox = c * cell;
          const oy = r * cell;
          // Interlocking key-fret motif
          shapes.push(openLine([
            { x: ox, y: oy + u },
            { x: ox + u * 2, y: oy + u },
            { x: ox + u * 2, y: oy + u * 3 },
            { x: ox + u * 4, y: oy + u * 3 },
          ]));
          shapes.push(openLine([
            { x: ox + u, y: oy },
            { x: ox + u, y: oy + u * 2 },
            { x: ox + u * 3, y: oy + u * 2 },
            { x: ox + u * 3, y: oy + u * 4 },
          ]));
          shapes.push(openLine([
            { x: ox + u * 2, y: oy },
            { x: ox + u * 4, y: oy },
            { x: ox + u * 4, y: oy + u * 2 },
          ]));
        }
      }
      break;
    }

    case 'tatewaku': {
      const pitchX = 16 * scale;
      const periodY = 28 * scale;
      const amp = pitchX * 0.28;
      const cols = Math.ceil(spanW / pitchX) + 2;
      const steps = Math.max(24, Math.ceil(spanH / (2.5 * scale)));
      for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
        const bx = c * pitchX;
        const leftPts: Point2D[] = [];
        const rightPts: Point2D[] = [];
        for (let i = 0; i <= steps; i++) {
          const y = -halfH + (i / steps) * spanH;
          const wave = Math.sin((y / periodY) * Math.PI * 2) * amp;
          leftPts.push({ x: bx - pitchX * 0.16 + wave, y });
          rightPts.push({ x: bx + pitchX * 0.16 - wave, y });
        }
        shapes.push(openLine(leftPts), openLine(rightPts));
      }
      break;
    }

    case 'shippo': {
      const r = 12 * scale;
      const cols = Math.ceil(spanW / r) + 2;
      const rows = Math.ceil(spanH / r) + 2;
      for (let row = -Math.ceil(rows / 2); row <= Math.ceil(rows / 2); row++) {
        for (let col = -Math.ceil(cols / 2); col <= Math.ceil(cols / 2); col++) {
          if ((row + col) % 2 === 0) {
            shapes.push(openLine(makeArcPoints(col * r, row * r, r, 0, Math.PI * 2, 22)));
          }
        }
      }
      break;
    }

    case 'kaku-asa': {
      const pitch = 18 * scale;
      const cols = Math.ceil(spanW / pitch) + 2;
      const rows = Math.ceil(spanH / pitch) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          const x = c * pitch;
          const y = r * pitch;
          const h = pitch / 2;
          const ctr = { x, y };
          const corners = [
            { x: x - h, y: y - h },
            { x: x + h, y: y - h },
            { x: x + h, y: y + h },
            { x: x - h, y: y + h },
          ];
          const mids = [
            { x, y: y - h },
            { x: x + h, y },
            { x, y: y + h },
            { x: x - h, y },
          ];
          for (let i = 0; i < 4; i++) {
            shapes.push(insetTriangle(ctr, corners[i], mids[i], insetRatio));
            shapes.push(insetTriangle(ctr, mids[i], corners[(i + 1) % 4], insetRatio));
          }
        }
      }
      break;
    }

    case 'uroko': {
      const w = 15 * scale;
      const h = 13 * scale;
      const cols = Math.ceil(spanW / w) + 2;
      const rows = Math.ceil(spanH / h) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        const xOff = Math.abs(r) % 2 === 1 ? w * 0.5 : 0;
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          const cx = c * w + xOff;
          const cy = r * h;
          shapes.push(insetTriangle(
            { x: cx, y: cy - h * 0.5 },
            { x: cx + w * 0.5, y: cy + h * 0.5 },
            { x: cx - w * 0.5, y: cy + h * 0.5 },
            insetRatio
          ));
        }
      }
      break;
    }

    case 'chinese-window': {
      const pitch = 22 * scale;
      const h = pitch * 0.5;
      const cols = Math.ceil(spanW / pitch) + 2;
      const rows = Math.ceil(spanH / pitch) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          const cx = c * pitch;
          const cy = r * pitch;
          // Outer square + inner rotated square + connecting spokes
          shapes.push(openLine([
            { x: cx - h, y: cy - h },
            { x: cx + h, y: cy - h },
            { x: cx + h, y: cy + h },
            { x: cx - h, y: cy + h },
            { x: cx - h, y: cy - h },
          ]));
          const d = h * 0.62;
          shapes.push(openLine([
            { x: cx, y: cy - d },
            { x: cx + d, y: cy },
            { x: cx, y: cy + d },
            { x: cx - d, y: cy },
            { x: cx, y: cy - d },
          ]));
          shapes.push(openLine([{ x: cx, y: cy - h }, { x: cx, y: cy - d }]));
          shapes.push(openLine([{ x: cx, y: cy + d }, { x: cx, y: cy + h }]));
          shapes.push(openLine([{ x: cx - h, y: cy }, { x: cx - d, y: cy }]));
          shapes.push(openLine([{ x: cx + d, y: cy }, { x: cx + h, y: cy }]));
        }
      }
      break;
    }

    case 'chinese-coin': {
      const pitch = 19 * scale;
      const outerR = Math.max(3, pitch * 0.45 - web * 0.4);
      const innerSq = outerR * 0.65;
      const cols = Math.ceil(spanW / pitch) + 2;
      const rows = Math.ceil(spanH / pitch) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          const cx = c * pitch;
          const cy = r * pitch;
          // 4 circular arc petals around central square hole
          for (let q = 0; q < 4; q++) {
            const a0 = q * (Math.PI / 2) + 0.25;
            const a1 = (q + 1) * (Math.PI / 2) - 0.25;
            const outerArc = makeArcPoints(cx, cy, outerR, a0, a1, 5);
            const innerArc = makeArcPoints(cx, cy, innerSq * 0.72, a1, a0, 3);
            shapes.push(closePoly([...outerArc, ...innerArc]));
          }
          shapes.push(makeRoundedRect(cx, cy, innerSq * 0.7, innerSq * 0.7, 0.3));
        }
      }
      break;
    }

    case 'yagasuri': {
      const dx = 12 * scale;
      const dy = 18 * scale;
      const cols = Math.ceil(spanW / dx) + 2;
      const rows = Math.ceil(spanH / dy) + 2;
      for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
        const flip = Math.abs(c) % 2 === 1 ? -1 : 1;
        for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
          const cx = c * dx;
          const cy = r * dy;
          const hw = dx * 0.44 - web * 0.35;
          const hh = dy * 0.44 - web * 0.35;
          const tip = hh * 0.5 * flip;
          shapes.push(closePoly([
            { x: cx, y: cy - hh + tip * 0.4 },
            { x: cx + hw, y: cy - hh - tip * 0.4 },
            { x: cx + hw, y: cy + hh - tip * 0.4 },
            { x: cx, y: cy + hh + tip * 0.4 },
            { x: cx - hw, y: cy + hh - tip * 0.4 },
            { x: cx - hw, y: cy - hh - tip * 0.4 },
          ]));
        }
      }
      break;
    }

    case 'bamboo-weave': {
      const r = 13 * scale;
      const dx = r * 1.732;
      const dy = r * 1.5;
      const cols = Math.ceil(spanW / dx) + 2;
      const rows = Math.ceil(spanH / dy) + 2;
      for (let row = -Math.ceil(rows / 2); row <= Math.ceil(rows / 2); row++) {
        const xOff = Math.abs(row) % 2 === 1 ? dx * 0.5 : 0;
        for (let col = -Math.ceil(cols / 2); col <= Math.ceil(cols / 2); col++) {
          const cx = col * dx + xOff;
          const cy = row * dy;
          shapes.push(makeRegularPolygon(cx, cy, Math.max(2, r * 0.48 - web * 0.4), 6, Math.PI / 6));
          for (let i = 0; i < 6; i++) {
            const a = (i * Math.PI) / 3;
            const tx = cx + Math.cos(a) * r * 0.68;
            const ty = cy + Math.sin(a) * r * 0.68;
            shapes.push(makeRegularPolygon(tx, ty, Math.max(1.4, r * 0.24 - web * 0.25), 3, a));
          }
        }
      }
      break;
    }

    // -------------------- 3. ISLÂMICO & ÉTNICO --------------------
    case 'moroccan-trellis': {
      const pitchX = 20 * scale;
      const pitchY = 22 * scale;
      const cols = Math.ceil(spanW / pitchX) + 2;
      const rows = Math.ceil(spanH / (pitchY * 0.5)) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        const xOff = Math.abs(r) % 2 === 1 ? pitchX * 0.5 : 0;
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          const cx = c * pitchX + xOff;
          const cy = r * (pitchY * 0.5);
          const rx = Math.max(2.5, pitchX * 0.42 - web * 0.5);
          const ry = Math.max(3, pitchY * 0.44 - web * 0.5);
          shapes.push(closePoly([
            { x: cx, y: cy - ry },
            { x: cx + rx * 0.55, y: cy - ry * 0.62 },
            { x: cx + rx, y: cy - ry * 0.22 },
            { x: cx + rx * 0.72, y: cy },
            { x: cx + rx, y: cy + ry * 0.22 },
            { x: cx + rx * 0.55, y: cy + ry * 0.62 },
            { x: cx, y: cy + ry },
            { x: cx - rx * 0.55, y: cy + ry * 0.62 },
            { x: cx - rx, y: cy + ry * 0.22 },
            { x: cx - rx * 0.72, y: cy },
            { x: cx - rx, y: cy - ry * 0.22 },
            { x: cx - rx * 0.55, y: cy - ry * 0.62 },
          ]));
        }
      }
      break;
    }

    case 'alhambra-star': {
      const pitch = 22 * scale;
      const rStar = Math.max(3, pitch * 0.42 - web * 0.45);
      const rCross = Math.max(2.5, pitch * 0.34 - web * 0.4);
      const cols = Math.ceil(spanW / pitch) + 2;
      const rows = Math.ceil(spanH / pitch) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          const cx = c * pitch;
          const cy = r * pitch;
          shapes.push(makeStar(cx, cy, rStar, rStar * 0.58, 8, 0));
          shapes.push(makeCross(cx + pitch / 2, cy + pitch / 2, rCross, rCross * 0.38));
        }
      }
      break;
    }

    case 'islamic-rosette': {
      const pitch = 26 * scale;
      const dy = pitch * 0.866;
      const r = Math.max(4, pitch * 0.44 - web * 0.45);
      const cols = Math.ceil(spanW / pitch) + 2;
      const rows = Math.ceil(spanH / dy) + 2;
      for (let row = -Math.ceil(rows / 2); row <= Math.ceil(rows / 2); row++) {
        const xOff = Math.abs(row) % 2 === 1 ? pitch * 0.5 : 0;
        for (let col = -Math.ceil(cols / 2); col <= Math.ceil(cols / 2); col++) {
          const cx = col * pitch + xOff;
          const cy = row * dy;
          shapes.push(makeStar(cx, cy, r, r * 0.68, 12, 0));
          shapes.push(makeRegularPolygon(cx, cy, r * 0.32, 12, 0));
        }
      }
      break;
    }

    case 'zellige-arabesque': {
      const pitch = 22 * scale;
      const cols = Math.ceil(spanW / pitch) + 2;
      const rows = Math.ceil(spanH / pitch) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          const cx = c * pitch;
          const cy = r * pitch;
          const s = pitch * 0.48;
          shapes.push(openLine(makeStar(cx, cy, s, s * 0.45, 8, 0).points));
          shapes.push(openLine([
            { x: cx - s, y: cy - s },
            { x: cx + s, y: cy + s },
          ]));
          shapes.push(openLine([
            { x: cx + s, y: cy - s },
            { x: cx - s, y: cy + s },
          ]));
        }
      }
      break;
    }

    case 'egyptian-lotus': {
      const dx = 18 * scale;
      const dy = 20 * scale;
      const cols = Math.ceil(spanW / dx) + 2;
      const rows = Math.ceil(spanH / dy) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        const xOff = Math.abs(r) % 2 === 1 ? dx * 0.5 : 0;
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          const cx = c * dx + xOff;
          const cy = r * dy;
          const w = Math.max(3, dx * 0.42 - web * 0.4);
          const h = Math.max(4, dy * 0.42 - web * 0.4);
          // 3 lotus petals fanning upward
          shapes.push(closePoly([
            { x: cx, y: cy + h },
            { x: cx + w * 0.35, y: cy },
            { x: cx, y: cy - h },
            { x: cx - w * 0.35, y: cy },
          ]));
          shapes.push(closePoly([
            { x: cx + w * 0.15, y: cy + h * 0.8 },
            { x: cx + w, y: cy - h * 0.25 },
            { x: cx + w * 0.55, y: cy - h * 0.7 },
            { x: cx + w * 0.32, y: cy + h * 0.1 },
          ]));
          shapes.push(closePoly([
            { x: cx - w * 0.15, y: cy + h * 0.8 },
            { x: cx - w * 0.32, y: cy + h * 0.1 },
            { x: cx - w * 0.55, y: cy - h * 0.7 },
            { x: cx - w, y: cy - h * 0.25 },
          ]));
        }
      }
      break;
    }

    case 'aztec-steps': {
      const step = 4.5 * scale;
      const periodX = step * 6;
      const pitchY = step * 3.5;
      const rows = Math.ceil(spanH / pitchY) + 2;
      const cols = Math.ceil(spanW / periodX) + 3;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        const y0 = r * pitchY;
        const pts: Point2D[] = [];
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          const x = c * periodX;
          pts.push(
            { x, y: y0 },
            { x: x + step, y: y0 },
            { x: x + step, y: y0 - step },
            { x: x + step * 2, y: y0 - step },
            { x: x + step * 2, y: y0 - step * 2 },
            { x: x + step * 4, y: y0 - step * 2 },
            { x: x + step * 4, y: y0 - step },
            { x: x + step * 5, y: y0 - step },
            { x: x + step * 5, y: y0 }
          );
        }
        shapes.push(openLine(pts));
      }
      break;
    }

    case 'african-weave': {
      const pitch = 20 * scale;
      const cols = Math.ceil(spanW / pitch) + 2;
      const rows = Math.ceil(spanH / pitch) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          const cx = c * pitch;
          const cy = r * pitch;
          if ((r + c) % 2 === 0) {
            shapes.push(makeRegularPolygon(cx, cy, Math.max(2.5, pitch * 0.42 - web * 0.4), 4, 0));
          } else {
            const w = Math.max(3, pitch * 0.78 - web);
            const barH = Math.max(1.5, pitch * 0.16 - web * 0.25);
            shapes.push(makeRoundedRect(cx, cy - pitch * 0.22, w, barH, 0.4));
            shapes.push(makeRoundedRect(cx, cy, w * 0.7, barH, 0.4));
            shapes.push(makeRoundedRect(cx, cy + pitch * 0.22, w, barH, 0.4));
          }
        }
      }
      break;
    }

    case 'mexican-talavera': {
      const pitch = 22 * scale;
      const r = Math.max(3, pitch * 0.42 - web * 0.4);
      const cols = Math.ceil(spanW / pitch) + 2;
      const rows = Math.ceil(spanH / pitch) + 2;
      for (let row = -Math.ceil(rows / 2); row <= Math.ceil(rows / 2); row++) {
        for (let col = -Math.ceil(cols / 2); col <= Math.ceil(cols / 2); col++) {
          const cx = col * pitch;
          const cy = row * pitch;
          for (let i = 0; i < 4; i++) {
            const a = (i * Math.PI) / 2;
            const px = cx + Math.cos(a) * r * 0.56;
            const py = cy + Math.sin(a) * r * 0.56;
            shapes.push(makeRegularPolygon(px, py, r * 0.3, 10));
          }
          shapes.push(makeRegularPolygon(cx + pitch / 2, cy + pitch / 2, r * 0.35, 4, 0));
        }
      }
      break;
    }

    case 'tribal-zigzag': {
      const stepX = 14 * scale;
      const pitchY = 14 * scale;
      const rows = Math.ceil(spanH / pitchY) + 2;
      const cols = Math.ceil(spanW / stepX) + 4;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        const y0 = r * pitchY;
        const pts: Point2D[] = [];
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          pts.push({ x: c * stepX, y: y0 + (Math.abs(c) % 2 === 0 ? -pitchY * 0.35 : pitchY * 0.35) });
          if (Math.abs(c) % 2 === 0) {
            shapes.push(makeRegularPolygon(c * stepX, y0 + pitchY * 0.12, Math.max(1.5, stepX * 0.2), 4, 0));
          }
        }
        shapes.push(openLine(pts));
      }
      break;
    }

    case 'stained-glass': {
      const dx = 16 * scale;
      const dy = 24 * scale;
      const cols = Math.ceil(spanW / dx) + 2;
      const rows = Math.ceil(spanH / (dy * 0.72)) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        const xOff = Math.abs(r) % 2 === 1 ? dx * 0.5 : 0;
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          const cx = c * dx + xOff;
          const cy = r * (dy * 0.72);
          const rx = Math.max(2.5, dx * 0.44 - web * 0.45);
          const ry = Math.max(4, dy * 0.44 - web * 0.45);
          const pts: Point2D[] = [
            { x: cx - rx, y: cy + ry * 0.65 },
            { x: cx - rx, y: cy - ry * 0.1 },
            { x: cx - rx * 0.75, y: cy - ry * 0.55 },
            { x: cx, y: cy - ry },
            { x: cx + rx * 0.75, y: cy - ry * 0.55 },
            { x: cx + rx, y: cy - ry * 0.1 },
            { x: cx + rx, y: cy + ry * 0.65 },
          ];
          shapes.push(closePoly(pts));
        }
      }
      break;
    }

    // -------------------- 4. HEXÁGONOS & TRIÂNGULOS --------------------
    case 'hex-concentric': {
      const r = 13 * scale;
      const dx = r * 1.5;
      const dy = r * Math.sqrt(3);
      const cols = Math.ceil(spanW / dx) + 2;
      const rows = Math.ceil(spanH / dy) + 2;
      for (let col = -Math.ceil(cols / 2); col <= Math.ceil(cols / 2); col++) {
        const yOff = Math.abs(col) % 2 === 1 ? dy * 0.5 : 0;
        for (let row = -Math.ceil(rows / 2); row <= Math.ceil(rows / 2); row++) {
          const cx = col * dx;
          const cy = row * dy + yOff;
          for (const frac of [0.92, 0.65, 0.38]) {
            shapes.push(openLine(makeRegularPolygon(cx, cy, r * frac, 6, 0).points));
          }
        }
      }
      break;
    }

    case 'hex-interlocked': {
      const r = 13 * scale;
      const dx = r * 1.5;
      const dy = r * Math.sqrt(3);
      const cols = Math.ceil(spanW / dx) + 2;
      const rows = Math.ceil(spanH / dy) + 2;
      for (let col = -Math.ceil(cols / 2); col <= Math.ceil(cols / 2); col++) {
        const yOff = Math.abs(col) % 2 === 1 ? dy * 0.5 : 0;
        for (let row = -Math.ceil(rows / 2); row <= Math.ceil(rows / 2); row++) {
          const cx = col * dx;
          const cy = row * dy + yOff;
          const center = { x: cx, y: cy };
          const v = Array.from({ length: 6 }, (_, i) => {
            const a = (i * Math.PI) / 3;
            return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r };
          });
          for (let i = 0; i < 6; i += 2) {
            shapes.push(insetPoly([center, v[i], v[(i + 1) % 6], v[(i + 2) % 6]], insetRatio));
          }
        }
      }
      break;
    }

    case 'triangles-pinwheel': {
      const pitch = 20 * scale;
      const h = pitch * 0.5;
      const cols = Math.ceil(spanW / pitch) + 2;
      const rows = Math.ceil(spanH / pitch) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          const cx = c * pitch;
          const cy = r * pitch;
          const ctr = { x: cx, y: cy };
          const pts = [
            { x: cx - h, y: cy - h },
            { x: cx + h, y: cy - h },
            { x: cx + h, y: cy + h },
            { x: cx - h, y: cy + h },
          ];
          for (let i = 0; i < 4; i++) {
            const a = pts[i];
            const b = pts[(i + 1) % 4];
            const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
            shapes.push(insetTriangle(ctr, a, mid, insetRatio));
          }
        }
      }
      break;
    }

    case 'triangles-mosaic': {
      const pitch = 16 * scale;
      const cols = Math.ceil(spanW / pitch) + 2;
      const rows = Math.ceil(spanH / pitch) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          const x = c * pitch;
          const y = r * pitch;
          const a = { x, y };
          const b = { x: x + pitch, y };
          const d = { x: x + pitch, y: y + pitch };
          const e = { x, y: y + pitch };
          if ((r + c) % 2 === 0) {
            shapes.push(insetTriangle(a, b, d, insetRatio));
            shapes.push(insetTriangle(a, d, e, insetRatio));
          } else {
            shapes.push(insetTriangle(a, b, e, insetRatio));
            shapes.push(insetTriangle(b, d, e, insetRatio));
          }
        }
      }
      break;
    }

    case 'sierpinski-mesh': {
      const side = 24 * scale;
      const h = (side * Math.sqrt(3)) / 2;
      const cols = Math.ceil(spanW / side) + 2;
      const rows = Math.ceil(spanH / h) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        const xOff = Math.abs(r) % 2 === 1 ? side * 0.5 : 0;
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          const cx = c * side + xOff;
          const cy = r * h;
          const p0 = { x: cx, y: cy - h / 2 };
          const p1 = { x: cx + side / 2, y: cy + h / 2 };
          const p2 = { x: cx - side / 2, y: cy + h / 2 };
          const m01 = { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 };
          const m12 = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
          const m20 = { x: (p2.x + p0.x) / 2, y: (p2.y + p0.y) / 2 };
          shapes.push(insetTriangle(p0, m01, m20, insetRatio));
          shapes.push(insetTriangle(m01, p1, m12, insetRatio));
          shapes.push(insetTriangle(m20, m12, p2, insetRatio));
          shapes.push(insetTriangle(m01, m12, m20, insetRatio * 0.85));
        }
      }
      break;
    }

    case 'hex-stars': {
      const pitch = 21 * scale;
      const dy = pitch * 0.866;
      const r = Math.max(3, pitch * 0.45 - web * 0.4);
      const cols = Math.ceil(spanW / pitch) + 2;
      const rows = Math.ceil(spanH / dy) + 2;
      for (let row = -Math.ceil(rows / 2); row <= Math.ceil(rows / 2); row++) {
        const xOff = Math.abs(row) % 2 === 1 ? pitch * 0.5 : 0;
        for (let col = -Math.ceil(cols / 2); col <= Math.ceil(cols / 2); col++) {
          shapes.push(makeStar(col * pitch + xOff, row * dy, r, r * 0.54, 6, 0));
        }
      }
      break;
    }

    // -------------------- 5. CÍRCULOS & PONTOS --------------------
    case 'circles-concentric': {
      const pitch = 20 * scale;
      const r = pitch * 0.48;
      const cols = Math.ceil(spanW / pitch) + 2;
      const rows = Math.ceil(spanH / pitch) + 2;
      for (let row = -Math.ceil(rows / 2); row <= Math.ceil(rows / 2); row++) {
        for (let col = -Math.ceil(cols / 2); col <= Math.ceil(cols / 2); col++) {
          const cx = col * pitch;
          const cy = row * pitch;
          for (const frac of [0.95, 0.65, 0.35]) {
            shapes.push(openLine(makeArcPoints(cx, cy, r * frac, 0, Math.PI * 2, 20)));
          }
        }
      }
      break;
    }

    case 'double-bubble': {
      const pitch = 18 * scale;
      const bigR = Math.max(2.5, pitch * 0.38 - web * 0.45);
      const smallR = Math.max(1.4, pitch * 0.2 - web * 0.3);
      const cols = Math.ceil(spanW / pitch) + 2;
      const rows = Math.ceil(spanH / pitch) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          shapes.push(makeRegularPolygon(c * pitch, r * pitch, bigR, 16));
          shapes.push(makeRegularPolygon(c * pitch + pitch / 2, r * pitch + pitch / 2, smallR, 12));
        }
      }
      break;
    }

    case 'semicircles': {
      const pitch = 16 * scale;
      const r = Math.max(2.5, pitch * 0.46 - web * 0.45);
      const cols = Math.ceil(spanW / pitch) + 2;
      const rows = Math.ceil(spanH / (pitch * 0.6)) + 2;
      for (let row = -Math.ceil(rows / 2); row <= Math.ceil(rows / 2); row++) {
        const xOff = Math.abs(row) % 2 === 1 ? pitch * 0.5 : 0;
        for (let col = -Math.ceil(cols / 2); col <= Math.ceil(cols / 2); col++) {
          const cx = col * pitch + xOff;
          const cy = row * (pitch * 0.6);
          const arc = makeArcPoints(cx, cy + r * 0.35, r, Math.PI, Math.PI * 2, 12);
          shapes.push(closePoly(arc));
        }
      }
      break;
    }

    case 'circles-diamonds': {
      const pitch = 18 * scale;
      const r = Math.max(2.2, pitch * 0.34 - web * 0.4);
      const cols = Math.ceil(spanW / pitch) + 2;
      const rows = Math.ceil(spanH / pitch) + 2;
      for (let row = -Math.ceil(rows / 2); row <= Math.ceil(rows / 2); row++) {
        for (let col = -Math.ceil(cols / 2); col <= Math.ceil(cols / 2); col++) {
          shapes.push(makeRegularPolygon(col * pitch, row * pitch, r, 14));
          shapes.push(makeRegularPolygon(col * pitch + pitch / 2, row * pitch + pitch / 2, r * 0.88, 4, 0));
        }
      }
      break;
    }

    case 'circles-squares': {
      const pitch = 16 * scale;
      const sz = Math.max(2.5, pitch * 0.78 - web);
      const cols = Math.ceil(spanW / pitch) + 2;
      const rows = Math.ceil(spanH / pitch) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          if ((r + c) % 2 === 0) {
            shapes.push(makeRegularPolygon(c * pitch, r * pitch, sz * 0.5, 16));
          } else {
            shapes.push(makeRoundedRect(c * pitch, r * pitch, sz, sz, sz * 0.14));
          }
        }
      }
      break;
    }

    case 'almond-eyes': {
      const dx = 14 * scale;
      const dy = 20 * scale;
      const cols = Math.ceil(spanW / dx) + 2;
      const rows = Math.ceil(spanH / (dy * 0.65)) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        const xOff = Math.abs(r) % 2 === 1 ? dx * 0.5 : 0;
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          const cx = c * dx + xOff;
          const cy = r * (dy * 0.65);
          const rx = Math.max(2, dx * 0.42 - web * 0.45);
          const ry = Math.max(3.5, dy * 0.46 - web * 0.45);
          const pts: Point2D[] = [];
          for (let i = 0; i <= 12; i++) {
            const t = (i / 12) * Math.PI * 2;
            const s = Math.sin(t);
            pts.push({ x: cx + Math.sign(s) * Math.pow(Math.abs(s), 1.35) * rx, y: cy + Math.cos(t) * ry });
          }
          shapes.push({ points: pts, closed: true });
        }
      }
      break;
    }

    case 'polka-grid': {
      const pitch = 14 * scale;
      const r = Math.max(1.6, pitch * 0.38 - web * 0.45);
      const cols = Math.ceil(spanW / pitch) + 2;
      const rows = Math.ceil(spanH / pitch) + 2;
      for (let row = -Math.ceil(rows / 2); row <= Math.ceil(rows / 2); row++) {
        for (let col = -Math.ceil(cols / 2); col <= Math.ceil(cols / 2); col++) {
          shapes.push(makeRegularPolygon(col * pitch, row * pitch, r, 16));
        }
      }
      break;
    }

    // -------------------- 6. ONDAS & ESCAMAS --------------------
    case 'waves-smooth': {
      const pitchY = 8.5 * scale;
      const periodX = 24 * scale;
      const amp = pitchY * 0.42;
      const rows = Math.ceil(spanH / pitchY) + 2;
      const steps = Math.max(30, Math.ceil(spanW / (2 * scale)));
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        const pts: Point2D[] = [];
        for (let i = 0; i <= steps; i++) {
          const x = -halfW + (i / steps) * spanW;
          pts.push({ x, y: r * pitchY + Math.sin((x / periodX) * Math.PI * 2) * amp });
        }
        shapes.push(openLine(pts));
      }
      break;
    }

    case 'waves-double': {
      const pitchY = 14 * scale;
      const periodX = 24 * scale;
      const amp = 3.2 * scale;
      const rows = Math.ceil(spanH / pitchY) + 2;
      const steps = Math.max(30, Math.ceil(spanW / (2 * scale)));
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        for (const offset of [-1.8 * scale, 1.8 * scale]) {
          const pts: Point2D[] = [];
          for (let i = 0; i <= steps; i++) {
            const x = -halfW + (i / steps) * spanW;
            pts.push({ x, y: r * pitchY + offset + Math.sin((x / periodX) * Math.PI * 2) * amp });
          }
          shapes.push(openLine(pts));
        }
      }
      break;
    }

    case 'waves-ripple': {
      const pitchX = 8 * scale;
      const periodY = 26 * scale;
      const amp = pitchX * 0.5;
      const cols = Math.ceil(spanW / pitchX) + 2;
      const steps = Math.max(24, Math.ceil(spanH / (2.5 * scale)));
      for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
        const phase = c * 0.55;
        const pts: Point2D[] = [];
        for (let i = 0; i <= steps; i++) {
          const y = -halfH + (i / steps) * spanH;
          pts.push({ x: c * pitchX + Math.sin((y / periodY) * Math.PI * 2 + phase) * amp, y });
        }
        shapes.push(openLine(pts));
      }
      break;
    }

    case 'scales-classic': {
      const pitchX = 18 * scale;
      const pitchY = 10 * scale;
      const r = Math.max(2.5, pitchX * 0.45 - web * 0.55);
      const cols = Math.ceil(spanW / pitchX) + 2;
      const rows = Math.ceil(spanH / pitchY) + 2;
      for (let row = -Math.ceil(rows / 2); row <= Math.ceil(rows / 2); row++) {
        const xOff = Math.abs(row) % 2 === 1 ? pitchX * 0.5 : 0;
        for (let col = -Math.ceil(cols / 2); col <= Math.ceil(cols / 2); col++) {
          const cx = col * pitchX + xOff;
          const cy = row * pitchY;
          const arc = makeArcPoints(cx, cy + r * 0.35, r, Math.PI * 1.08, Math.PI * 1.92, 10);
          arc.push({ x: cx, y: cy + r * 0.22 });
          shapes.push(closePoly(arc));
        }
      }
      break;
    }

    case 'scales-layered': {
      const r = 11 * scale;
      const dx = r * 2;
      const dy = r * 0.82;
      const cols = Math.ceil(spanW / dx) + 2;
      const rows = Math.ceil(spanH / dy) + 2;
      for (let row = -Math.ceil(rows / 2); row <= Math.ceil(rows / 2); row++) {
        const xOff = Math.abs(row) % 2 === 1 ? r : 0;
        for (let col = -Math.ceil(cols / 2); col <= Math.ceil(cols / 2); col++) {
          const cx = col * dx + xOff;
          const cy = row * dy;
          shapes.push(openLine(makeArcPoints(cx, cy, r, 0, Math.PI, 12)));
          shapes.push(openLine(makeArcPoints(cx, cy, r * 0.65, 0.15, Math.PI - 0.15, 10)));
        }
      }
      break;
    }

    case 'serpentine-flow': {
      const pitchY = 13 * scale;
      const periodX = 22 * scale;
      const amp = pitchY * 0.34;
      const rows = Math.ceil(spanH / pitchY) + 2;
      const steps = Math.max(28, Math.ceil(spanW / (2 * scale)));
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        const sign = Math.abs(r) % 2 === 0 ? 1 : -1;
        const pts: Point2D[] = [];
        for (let i = 0; i <= steps; i++) {
          const x = -halfW + (i / steps) * spanW;
          pts.push({ x, y: r * pitchY + sign * Math.sin((x / periodX) * Math.PI * 2) * amp });
        }
        shapes.push(openLine(pts));
      }
      break;
    }

    case 'zebra-organic': {
      const pitchY = 9 * scale;
      const rows = Math.ceil(spanH / pitchY) + 2;
      const steps = Math.max(30, Math.ceil(spanW / (2.5 * scale)));
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        const pts: Point2D[] = [];
        for (let i = 0; i <= steps; i++) {
          const x = -halfW + (i / steps) * spanW;
          const w1 = Math.sin(x / (18 * scale) + r * 0.7) * 2.8 * scale;
          const w2 = Math.cos(x / (9 * scale) - r * 1.1) * 1.3 * scale;
          pts.push({ x, y: r * pitchY + w1 + w2 });
        }
        shapes.push(openLine(pts));
      }
      break;
    }

    // -------------------- 7. LINHAS & TÊXTIL --------------------
    case 'stripes': {
      const pitch = Math.max(4, 7.5 * scale);
      const rows = Math.ceil(spanH / pitch) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        shapes.push(openLine([{ x: -halfW, y: r * pitch }, { x: halfW, y: r * pitch }]));
      }
      break;
    }

    case 'chevron': {
      const pitchX = 16 * scale;
      const pitchY = 10 * scale;
      const amp = pitchY * 0.45;
      const rows = Math.ceil(spanH / pitchY) + 2;
      const cols = Math.ceil(spanW / (pitchX * 0.5)) + 4;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        const pts: Point2D[] = [];
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          pts.push({ x: c * (pitchX * 0.5), y: r * pitchY + (Math.abs(c) % 2 === 0 ? -amp : amp) });
        }
        shapes.push(openLine(pts));
      }
      break;
    }

    case 'chevron-double': {
      const pitchX = 18 * scale;
      const pitchY = 15 * scale;
      const amp = 4.2 * scale;
      const rows = Math.ceil(spanH / pitchY) + 2;
      const cols = Math.ceil(spanW / (pitchX * 0.5)) + 4;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        for (const dy of [-2.2 * scale, 2.2 * scale]) {
          const pts: Point2D[] = [];
          for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
            pts.push({ x: c * (pitchX * 0.5), y: r * pitchY + dy + (Math.abs(c) % 2 === 0 ? -amp : amp) });
          }
          shapes.push(openLine(pts));
        }
      }
      break;
    }

    case 'herringbone': {
      const u = 6.5 * scale;
      const cell = u * 4;
      const cols = Math.ceil(spanW / cell) + 2;
      const rows = Math.ceil(spanH / cell) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          const ox = c * cell;
          const oy = r * cell;
          // 4 staggered herringbone tiles per repeating cell
          for (let k = 0; k < 4; k++) {
            const x = ox + k * u;
            const y = oy + k * u;
            shapes.push(makeRoundedRect(x + u, y + u * 0.5, u * 2 - web * 0.7, u - web * 0.7, 0.4));
            shapes.push(makeRoundedRect(x + u * 0.5, y + u * 2, u - web * 0.7, u * 2 - web * 0.7, 0.4));
          }
        }
      }
      break;
    }

    case 'basketweave': {
      const pitch = 18 * scale;
      const barLong = Math.max(4, pitch * 0.86 - web);
      const barShort = Math.max(2, pitch * 0.36 - web * 0.6);
      const cols = Math.ceil(spanW / pitch) + 2;
      const rows = Math.ceil(spanH / pitch) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          const cx = c * pitch;
          const cy = r * pitch;
          if ((r + c) % 2 === 0) {
            shapes.push(makeRoundedRect(cx, cy - pitch * 0.22, barLong, barShort, 0.5));
            shapes.push(makeRoundedRect(cx, cy + pitch * 0.22, barLong, barShort, 0.5));
          } else {
            shapes.push(makeRoundedRect(cx - pitch * 0.22, cy, barShort, barLong, 0.5));
            shapes.push(makeRoundedRect(cx + pitch * 0.22, cy, barShort, barLong, 0.5));
          }
        }
      }
      break;
    }

    case 'argyle': {
      const dx = 18 * scale;
      const dy = 24 * scale;
      const cols = Math.ceil(spanW / dx) + 2;
      const rows = Math.ceil(spanH / dy) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          const cx = c * dx;
          const cy = r * dy;
          shapes.push(openLine([
            { x: cx, y: cy - dy * 0.5 },
            { x: cx + dx * 0.5, y: cy },
            { x: cx, y: cy + dy * 0.5 },
            { x: cx - dx * 0.5, y: cy },
            { x: cx, y: cy - dy * 0.5 },
          ]));
          // Crossed diagonal stitch
          shapes.push(openLine([
            { x: cx - dx * 0.5, y: cy - dy * 0.5 },
            { x: cx + dx * 0.5, y: cy + dy * 0.5 },
          ]));
          shapes.push(openLine([
            { x: cx + dx * 0.5, y: cy - dy * 0.5 },
            { x: cx - dx * 0.5, y: cy + dy * 0.5 },
          ]));
        }
      }
      break;
    }

    case 'plaid-tartan': {
      const pitch = 20 * scale;
      const cols = Math.ceil(spanW / pitch) + 2;
      const rows = Math.ceil(spanH / pitch) + 2;
      for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
        const x = c * pitch;
        shapes.push(openLine([{ x, y: -halfH }, { x, y: halfH }]));
        shapes.push(openLine([{ x: x + 3.2 * scale, y: -halfH }, { x: x + 3.2 * scale, y: halfH }]));
        shapes.push(openLine([{ x: x + 9 * scale, y: -halfH }, { x: x + 9 * scale, y: halfH }]));
      }
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        const y = r * pitch;
        shapes.push(openLine([{ x: -halfW, y }, { x: halfW, y }]));
        shapes.push(openLine([{ x: -halfW, y: y + 3.2 * scale }, { x: halfW, y: y + 3.2 * scale }]));
        shapes.push(openLine([{ x: -halfW, y: y + 9 * scale }, { x: halfW, y: y + 9 * scale }]));
      }
      break;
    }

    case 'greek-key': {
      const u = 3.8 * scale;
      const cell = u * 5;
      const cols = Math.ceil(spanW / cell) + 2;
      const rows = Math.ceil(spanH / (u * 6)) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        const oy = r * (u * 6);
        const pts: Point2D[] = [];
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          const ox = c * cell;
          pts.push(
            { x: ox, y: oy + u * 4 },
            { x: ox, y: oy },
            { x: ox + u * 4, y: oy },
            { x: ox + u * 4, y: oy + u * 3 },
            { x: ox + u * 2, y: oy + u * 3 },
            { x: ox + u * 2, y: oy + u * 2 },
            { x: ox + u * 3, y: oy + u * 2 },
            { x: ox + u * 3, y: oy + u },
            { x: ox + u, y: oy + u },
            { x: ox + u, y: oy + u * 4 },
            { x: ox + u * 5, y: oy + u * 4 }
          );
        }
        shapes.push(openLine(pts));
      }
      break;
    }

    case 'labyrinth': {
      const u = 6.5 * scale;
      const cols = Math.ceil(spanW / u) + 2;
      const rows = Math.ceil(spanH / u) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          const x = c * u;
          const y = r * u;
          const h = hash2D(c, r, 11);
          if (h < 0.5) {
            shapes.push(openLine([{ x, y }, { x: x + u, y }]));
          } else {
            shapes.push(openLine([{ x, y }, { x, y: y + u }]));
          }
        }
      }
      break;
    }

    // -------------------- 8. DOBRADIÇAS FLEXÍVEIS (LIVING HINGES) --------------------
    case 'living-hinge-linear': {
      const pitchX = Math.max(2.2, 3.2 * scale);
      const slitLen = 18 * scale;
      const bridge = Math.max(1.8, web * 1.4);
      const pitchY = slitLen + bridge;
      const cols = Math.ceil(spanW / pitchX) + 2;
      const rows = Math.ceil(spanH / pitchY) + 3;
      for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
        const x = c * pitchX;
        const yOff = Math.abs(c) % 2 === 1 ? pitchY * 0.5 : 0;
        for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
          const y0 = r * pitchY + yOff;
          shapes.push(openLine([{ x, y: y0 }, { x, y: y0 + slitLen }]));
        }
      }
      break;
    }

    case 'living-hinge-wave': {
      const pitchX = Math.max(3, 4.2 * scale);
      const slitLen = 16 * scale;
      const bridge = Math.max(2, web * 1.5);
      const pitchY = slitLen + bridge;
      const cols = Math.ceil(spanW / pitchX) + 2;
      const rows = Math.ceil(spanH / pitchY) + 3;
      for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
        const bx = c * pitchX;
        const yOff = Math.abs(c) % 2 === 1 ? pitchY * 0.5 : 0;
        for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
          const y0 = r * pitchY + yOff;
          const pts: Point2D[] = [];
          for (let s = 0; s <= 8; s++) {
            const t = s / 8;
            pts.push({ x: bx + Math.sin(t * Math.PI) * (pitchX * 0.35), y: y0 + t * slitLen });
          }
          shapes.push(openLine(pts));
        }
      }
      break;
    }

    case 'living-hinge-diamond': {
      const dx = 11 * scale;
      const dy = 20 * scale;
      const cols = Math.ceil(spanW / dx) + 2;
      const rows = Math.ceil(spanH / (dy * 0.5)) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        const xOff = Math.abs(r) % 2 === 1 ? dx * 0.5 : 0;
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          const cx = c * dx + xOff;
          const cy = r * (dy * 0.5);
          const rx = dx * 0.34;
          const ry = dy * 0.42;
          // Left and right V-slits leaving vertical bridge tips
          shapes.push(openLine([
            { x: cx - rx * 0.15, y: cy - ry },
            { x: cx - rx, y: cy },
            { x: cx - rx * 0.15, y: cy + ry },
          ]));
          shapes.push(openLine([
            { x: cx + rx * 0.15, y: cy - ry },
            { x: cx + rx, y: cy },
            { x: cx + rx * 0.15, y: cy + ry },
          ]));
        }
      }
      break;
    }

    case 'living-hinge-lattice': {
      const pitchX = 6 * scale;
      const pitchY = 14 * scale;
      const cols = Math.ceil(spanW / pitchX) + 2;
      const rows = Math.ceil(spanH / pitchY) + 2;
      for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
        const x = c * pitchX;
        const yOff = Math.abs(c) % 2 === 1 ? pitchY * 0.5 : 0;
        for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
          const cy = r * pitchY + yOff;
          const h = pitchY * 0.36;
          shapes.push(openLine([{ x, y: cy - h }, { x, y: cy + h }]));
          shapes.push(openLine([{ x: x - pitchX * 0.28, y: cy }, { x: x + pitchX * 0.28, y: cy }]));
        }
      }
      break;
    }

    // -------------------- 9. RADIAL & ORGÂNICO --------------------
    case 'voronoi': {
      const cell = 17 * scale;
      const cols = Math.min(18, Math.ceil(spanW / cell) + 2);
      const rows = Math.min(18, Math.ceil(spanH / cell) + 2);
      const cMin = -Math.ceil(cols / 2);
      const cMax = Math.ceil(cols / 2);
      const rMin = -Math.ceil(rows / 2);
      const rMax = Math.ceil(rows / 2);

      const sites = new Map<string, Point2D>();
      for (let r = rMin - 1; r <= rMax + 1; r++) {
        for (let c = cMin - 1; c <= cMax + 1; c++) {
          const jx = (hash2D(c, r, 1) - 0.5) * 0.72 * cell;
          const jy = (hash2D(c, r, 2) - 0.5) * 0.72 * cell;
          sites.set(`${c},${r}`, { x: c * cell + jx, y: r * cell + jy });
        }
      }

      for (let r = rMin; r <= rMax; r++) {
        for (let c = cMin; c <= cMax; c++) {
          const s = sites.get(`${c},${r}`)!;
          let poly: Point2D[] = [
            { x: s.x - cell * 1.5, y: s.y - cell * 1.5 },
            { x: s.x + cell * 1.5, y: s.y - cell * 1.5 },
            { x: s.x + cell * 1.5, y: s.y + cell * 1.5 },
            { x: s.x - cell * 1.5, y: s.y + cell * 1.5 },
          ];
          for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
              if (dr === 0 && dc === 0) continue;
              const nb = sites.get(`${c + dc},${r + dr}`);
              if (!nb) continue;
              const a = nb.x - s.x;
              const b = nb.y - s.y;
              const mx = (s.x + nb.x) / 2;
              const my = (s.y + nb.y) / 2;
              poly = clipHalfPlane(poly, a, b, a * mx + b * my);
              if (poly.length < 3) break;
            }
            if (poly.length < 3) break;
          }
          if (poly.length >= 3) {
            shapes.push(insetPoly(poly, Math.max(0.5, insetRatio)));
          }
        }
      }
      break;
    }

    case 'delaunay': {
      const cell = 17 * scale;
      const cols = Math.min(20, Math.ceil(spanW / cell) + 2);
      const rows = Math.min(20, Math.ceil(spanH / cell) + 2);
      const cMin = -Math.ceil(cols / 2);
      const cMax = Math.ceil(cols / 2);
      const rMin = -Math.ceil(rows / 2);
      const rMax = Math.ceil(rows / 2);

      const ptAt = (c: number, r: number): Point2D => ({
        x: c * cell + (hash2D(c, r, 3) - 0.5) * cell * 0.55,
        y: r * cell + (hash2D(c, r, 4) - 0.5) * cell * 0.55,
      });

      for (let r = rMin; r < rMax; r++) {
        for (let c = cMin; c < cMax; c++) {
          const p00 = ptAt(c, r);
          const p10 = ptAt(c + 1, r);
          const p11 = ptAt(c + 1, r + 1);
          const p01 = ptAt(c, r + 1);
          if (hash2D(c, r, 5) > 0.5) {
            shapes.push(insetTriangle(p00, p10, p11, insetRatio));
            shapes.push(insetTriangle(p00, p11, p01, insetRatio));
          } else {
            shapes.push(insetTriangle(p00, p10, p01, insetRatio));
            shapes.push(insetTriangle(p10, p11, p01, insetRatio));
          }
        }
      }
      break;
    }

    case 'concentric-rings': {
      const step = Math.max(3.5, 6.5 * scale);
      const maxR = Math.hypot(halfW, halfH);
      for (let r = step; r <= maxR; r += step) {
        shapes.push(openLine(makeArcPoints(0, 0, r, 0, Math.PI * 2, Math.min(64, Math.max(24, Math.round(r * 0.8))))));
      }
      break;
    }

    case 'hex-rings': {
      const step = Math.max(4, 7.5 * scale);
      const maxR = Math.hypot(halfW, halfH) * 1.15;
      for (let r = step; r <= maxR; r += step) {
        shapes.push(openLine(makeRegularPolygon(0, 0, r, 6, 0).points));
      }
      break;
    }

    case 'sunburst': {
      const rays = Math.max(12, Math.min(48, Math.round(28 / Math.max(0.6, scale * 0.8))));
      const maxR = Math.hypot(halfW, halfH) * 1.1;
      const innerR = 4 * scale;
      for (let i = 0; i < rays; i++) {
        const a = (i * Math.PI * 2) / rays;
        shapes.push(openLine([
          { x: Math.cos(a) * innerR, y: Math.sin(a) * innerR },
          { x: Math.cos(a) * maxR, y: Math.sin(a) * maxR },
        ]));
      }
      break;
    }

    case 'spiral': {
      const spacing = Math.max(3.5, 6.5 * scale);
      const maxR = Math.hypot(halfW, halfH);
      const maxTheta = (maxR / spacing) * Math.PI * 2;
      const pts: Point2D[] = [];
      const totalSteps = Math.min(480, Math.max(120, Math.round(maxTheta * 10)));
      for (let i = 0; i <= totalSteps; i++) {
        const theta = (i / totalSteps) * maxTheta;
        const r = (theta / (Math.PI * 2)) * spacing;
        pts.push({ x: Math.cos(theta) * r, y: Math.sin(theta) * r });
      }
      shapes.push(openLine(pts));
      break;
    }

    case 'sunflower-fibonacci': {
      const goldenAngle = 2.399963229728653; // ~137.508 deg
      const cScale = 4.8 * scale;
      const maxR = Math.hypot(halfW, halfH) * 1.05;
      const maxN = Math.min(260, Math.floor((maxR / cScale) ** 2));
      for (let n = 1; n <= maxN; n++) {
        const r = cScale * Math.sqrt(n);
        const theta = n * goldenAngle;
        const dotR = Math.max(1.2, Math.min(4.2 * scale, (1.4 + 0.14 * Math.sqrt(n)) * scale - web * 0.25));
        shapes.push(makeRegularPolygon(Math.cos(theta) * r, Math.sin(theta) * r, dotR, 10));
      }
      break;
    }

    case 'wood-grain': {
      const pitchY = 5.5 * scale;
      const rows = Math.ceil(spanH / pitchY) + 3;
      const steps = 36;
      const knotX = 12 * scale;
      const knotY = -4 * scale;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        const pts: Point2D[] = [];
        for (let i = 0; i <= steps; i++) {
          const x = -halfW + (i / steps) * spanW;
          const baseY = r * pitchY;
          const dx = (x - knotX) / (26 * scale);
          const dy = (baseY - knotY) / (18 * scale);
          const dist2 = dx * dx + dy * dy;
          const knotPush = Math.exp(-dist2 * 1.4) * (baseY >= knotY ? 1 : -1) * 9 * scale;
          const wave = Math.sin(x / (24 * scale) + r * 0.25) * 2.2 * scale;
          pts.push({ x, y: baseY + knotPush + wave });
        }
        shapes.push(openLine(pts));
      }
      break;
    }

    // -------------------- 10. FOLHAS, FLORES & ESTRELAS --------------------
    case 'petals': {
      const pitch = 20 * scale;
      const r = Math.max(3, pitch * 0.44 - web * 0.4);
      const cols = Math.ceil(spanW / pitch) + 2;
      const rows = Math.ceil(spanH / pitch) + 2;
      for (let row = -Math.ceil(rows / 2); row <= Math.ceil(rows / 2); row++) {
        for (let col = -Math.ceil(cols / 2); col <= Math.ceil(cols / 2); col++) {
          const cx = col * pitch;
          const cy = row * pitch;
          for (let i = 0; i < 4; i++) {
            const a = (i * Math.PI) / 2 + Math.PI / 4;
            const px = cx + Math.cos(a) * (r * 0.56);
            const py = cy + Math.sin(a) * (r * 0.56);
            const rx = r * 0.42;
            const ry = r * 0.22;
            const pts: Point2D[] = [];
            for (let k = 0; k <= 10; k++) {
              const t = (k / 10) * Math.PI * 2;
              const lx = Math.cos(t) * rx;
              const ly = Math.sin(t) * ry;
              pts.push({
                x: px + lx * Math.cos(a) - ly * Math.sin(a),
                y: py + lx * Math.sin(a) + ly * Math.cos(a),
              });
            }
            shapes.push({ points: pts, closed: true });
          }
        }
      }
      break;
    }

    case 'flower-6': {
      const pitch = 22 * scale;
      const dy = pitch * 0.866;
      const r = Math.max(3, pitch * 0.44 - web * 0.4);
      const cols = Math.ceil(spanW / pitch) + 2;
      const rows = Math.ceil(spanH / dy) + 2;
      for (let row = -Math.ceil(rows / 2); row <= Math.ceil(rows / 2); row++) {
        const xOff = Math.abs(row) % 2 === 1 ? pitch * 0.5 : 0;
        for (let col = -Math.ceil(cols / 2); col <= Math.ceil(cols / 2); col++) {
          const cx = col * pitch + xOff;
          const cy = row * dy;
          for (let i = 0; i < 6; i++) {
            const a = (i * Math.PI) / 3;
            const px = cx + Math.cos(a) * (r * 0.55);
            const py = cy + Math.sin(a) * (r * 0.55);
            const rx = r * 0.36;
            const ry = r * 0.17;
            const pts: Point2D[] = [];
            for (let k = 0; k <= 8; k++) {
              const t = (k / 8) * Math.PI * 2;
              const lx = Math.cos(t) * rx;
              const ly = Math.sin(t) * ry;
              pts.push({
                x: px + lx * Math.cos(a) - ly * Math.sin(a),
                y: py + lx * Math.sin(a) + ly * Math.cos(a),
              });
            }
            shapes.push({ points: pts, closed: true });
          }
        }
      }
      break;
    }

    case 'botanical-leaves': {
      const dx = 14 * scale;
      const dy = 14 * scale;
      const cols = Math.ceil(spanW / dx) + 2;
      const rows = Math.ceil(spanH / dy) + 2;
      for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
        const angle = Math.abs(c) % 2 === 0 ? -Math.PI / 4 : Math.PI / 4;
        for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
          const cx = c * dx;
          const cy = r * dy;
          const rx = Math.max(2.5, dx * 0.48 - web * 0.35);
          const ry = rx * 0.44;
          const pts: Point2D[] = [];
          for (let k = 0; k <= 10; k++) {
            const t = (k / 10) * Math.PI * 2;
            const lx = Math.cos(t) * rx;
            const ly = Math.sin(t) * ry;
            pts.push({
              x: cx + lx * Math.cos(angle) - ly * Math.sin(angle),
              y: cy + lx * Math.sin(angle) + ly * Math.cos(angle),
            });
          }
          shapes.push({ points: pts, closed: true });
        }
      }
      break;
    }

    case 'ginkgo-fan': {
      const dx = 18 * scale;
      const dy = 15 * scale;
      const r = Math.max(3, dx * 0.44 - web * 0.4);
      const cols = Math.ceil(spanW / dx) + 2;
      const rows = Math.ceil(spanH / dy) + 2;
      for (let row = -Math.ceil(rows / 2); row <= Math.ceil(rows / 2); row++) {
        const xOff = Math.abs(row) % 2 === 1 ? dx * 0.5 : 0;
        for (let col = -Math.ceil(cols / 2); col <= Math.ceil(cols / 2); col++) {
          const cx = col * dx + xOff;
          const cy = row * dy + r * 0.4;
          const arcL = makeArcPoints(cx, cy, r, -Math.PI * 0.85, -Math.PI * 0.54, 5);
          const notch = { x: cx, y: cy - r * 0.65 };
          const arcR = makeArcPoints(cx, cy, r, -Math.PI * 0.46, -Math.PI * 0.15, 5);
          shapes.push(closePoly([{ x: cx, y: cy }, ...arcL, notch, ...arcR]));
        }
      }
      break;
    }

    case 'quatrefoil': {
      const pitch = 20 * scale;
      const r = Math.max(3, pitch * 0.44 - web * 0.45);
      const cols = Math.ceil(spanW / pitch) + 2;
      const rows = Math.ceil(spanH / pitch) + 2;
      for (let row = -Math.ceil(rows / 2); row <= Math.ceil(rows / 2); row++) {
        for (let col = -Math.ceil(cols / 2); col <= Math.ceil(cols / 2); col++) {
          const cx = col * pitch;
          const cy = row * pitch;
          const pts: Point2D[] = [];
          const steps = 32;
          for (let i = 0; i <= steps; i++) {
            const a = (i / steps) * Math.PI * 2;
            const rad = r * (0.68 + 0.32 * Math.abs(Math.cos(2 * a)));
            pts.push({ x: cx + Math.cos(a) * rad, y: cy + Math.sin(a) * rad });
          }
          shapes.push({ points: pts, closed: true });
        }
      }
      break;
    }

    case 'stars-8': {
      const pitch = 20 * scale;
      const r = Math.max(3, pitch * 0.46 - web * 0.45);
      const cols = Math.ceil(spanW / pitch) + 2;
      const rows = Math.ceil(spanH / pitch) + 2;
      for (let row = -Math.ceil(rows / 2); row <= Math.ceil(rows / 2); row++) {
        for (let col = -Math.ceil(cols / 2); col <= Math.ceil(cols / 2); col++) {
          shapes.push(makeStar(col * pitch, row * pitch, r, r * 0.42, 8, 0));
        }
      }
      break;
    }

    case 'ogee': {
      const dx = 16 * scale;
      const dy = 24 * scale;
      const cols = Math.ceil(spanW / dx) + 2;
      const rows = Math.ceil(spanH / (dy * 0.5)) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        const xOff = Math.abs(r) % 2 === 1 ? dx * 0.5 : 0;
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          const cx = c * dx + xOff;
          const cy = r * (dy * 0.5);
          const rx = Math.max(2, dx * 0.44 - web * 0.45);
          const ry = Math.max(3.5, dy * 0.46 - web * 0.45);
          const pts: Point2D[] = [];
          const steps = 20;
          for (let i = 0; i <= steps; i++) {
            const t = (i / steps) * Math.PI * 2;
            const x = cx + Math.sin(t) * (0.65 + 0.35 * Math.sin(t) ** 2) * rx;
            const y = cy + Math.cos(t) * ry;
            pts.push({ x, y });
          }
          shapes.push({ points: pts, closed: true });
        }
      }
      break;
    }

    // -------------------- 11. DATAS & ESPECIAIS --------------------
    case 'jigsaw-puzzle': {
      const cell = 18 * scale;
      const cols = Math.ceil(spanW / cell) + 2;
      const rows = Math.ceil(spanH / cell) + 2;
      const cMin = -Math.ceil(cols / 2);
      const cMax = Math.ceil(cols / 2);
      const rMin = -Math.ceil(rows / 2);
      const rMax = Math.ceil(rows / 2);
      const tab = cell * 0.22;

      const buildEdge = (p0: Point2D, p1: Point2D, dir: number): Point2D[] => {
        const dx = p1.x - p0.x;
        const dy = p1.y - p0.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = (-dy / len) * dir;
        const ny = (dx / len) * dir;
        const lerp = (t: number, off: number): Point2D => ({
          x: p0.x + dx * t + nx * off,
          y: p0.y + dy * t + ny * off,
        });
        return [
          p0,
          lerp(0.36, 0),
          lerp(0.42, tab * 0.18),
          lerp(0.37, tab * 0.85),
          lerp(0.5, tab * 1.15),
          lerp(0.63, tab * 0.85),
          lerp(0.58, tab * 0.18),
          lerp(0.64, 0),
          p1,
        ];
      };

      for (let r = rMin; r <= rMax; r++) {
        const y = r * cell;
        const pts: Point2D[] = [];
        for (let c = cMin; c < cMax; c++) {
          const dir = hash2D(c, r, 31) > 0.5 ? 1 : -1;
          const seg = buildEdge({ x: c * cell, y }, { x: (c + 1) * cell, y }, dir);
          pts.push(...(pts.length ? seg.slice(1) : seg));
        }
        if (pts.length >= 2) shapes.push(openLine(pts));
      }
      for (let c = cMin; c <= cMax; c++) {
        const x = c * cell;
        const pts: Point2D[] = [];
        for (let r = rMin; r < rMax; r++) {
          const dir = hash2D(c, r, 47) > 0.5 ? 1 : -1;
          const seg = buildEdge({ x, y: r * cell }, { x, y: (r + 1) * cell }, dir);
          pts.push(...(pts.length ? seg.slice(1) : seg));
        }
        if (pts.length >= 2) shapes.push(openLine(pts));
      }
      break;
    }

    case 'hearts': {
      const pitch = 19 * scale;
      const r = Math.max(2.5, pitch * 0.39 - web * 0.4);
      const cols = Math.ceil(spanW / pitch) + 2;
      const rows = Math.ceil(spanH / (pitch * 0.88)) + 2;
      for (let row = -Math.ceil(rows / 2); row <= Math.ceil(rows / 2); row++) {
        const xOff = Math.abs(row) % 2 === 1 ? pitch * 0.5 : 0;
        for (let col = -Math.ceil(cols / 2); col <= Math.ceil(cols / 2); col++) {
          shapes.push(makeHeart(col * pitch + xOff, row * pitch * 0.88, r));
        }
      }
      break;
    }

    case 'christmas-trees': {
      const dx = 18 * scale;
      const dy = 22 * scale;
      const cols = Math.ceil(spanW / dx) + 2;
      const rows = Math.ceil(spanH / dy) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        const xOff = Math.abs(r) % 2 === 1 ? dx * 0.5 : 0;
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          const cx = c * dx + xOff;
          const cy = r * dy;
          const w = Math.max(3, dx * 0.42 - web * 0.4);
          const h = Math.max(4, dy * 0.42 - web * 0.4);
          shapes.push(closePoly([
            { x: cx, y: cy - h },
            { x: cx + w * 0.55, y: cy - h * 0.2 },
            { x: cx + w * 0.3, y: cy - h * 0.2 },
            { x: cx + w * 0.85, y: cy + h * 0.42 },
            { x: cx + w * 0.22, y: cy + h * 0.42 },
            { x: cx + w * 0.22, y: cy + h },
            { x: cx - w * 0.22, y: cy + h },
            { x: cx - w * 0.22, y: cy + h * 0.42 },
            { x: cx - w * 0.85, y: cy + h * 0.42 },
            { x: cx - w * 0.3, y: cy - h * 0.2 },
            { x: cx - w * 0.55, y: cy - h * 0.2 },
          ]));
        }
      }
      break;
    }

    case 'snowflakes': {
      const pitch = 22 * scale;
      const dy = pitch * 0.88;
      const r = Math.max(3.5, pitch * 0.42 - web * 0.3);
      const cols = Math.ceil(spanW / pitch) + 2;
      const rows = Math.ceil(spanH / dy) + 2;
      for (let row = -Math.ceil(rows / 2); row <= Math.ceil(rows / 2); row++) {
        const xOff = Math.abs(row) % 2 === 1 ? pitch * 0.5 : 0;
        for (let col = -Math.ceil(cols / 2); col <= Math.ceil(cols / 2); col++) {
          const cx = col * pitch + xOff;
          const cy = row * dy;
          for (let i = 0; i < 6; i++) {
            const a = (i * Math.PI) / 3;
            const ex = cx + Math.cos(a) * r;
            const ey = cy + Math.sin(a) * r;
            shapes.push(openLine([{ x: cx, y: cy }, { x: ex, y: ey }]));
            const bx = cx + Math.cos(a) * r * 0.62;
            const by = cy + Math.sin(a) * r * 0.62;
            const br = r * 0.32;
            shapes.push(openLine([
              { x: bx + Math.cos(a + 0.7) * br, y: by + Math.sin(a + 0.7) * br },
              { x: bx, y: by },
              { x: bx + Math.cos(a - 0.7) * br, y: by + Math.sin(a - 0.7) * br },
            ]));
          }
        }
      }
      break;
    }

    case 'halloween-bats': {
      const dx = 22 * scale;
      const dy = 15 * scale;
      const cols = Math.ceil(spanW / dx) + 2;
      const rows = Math.ceil(spanH / dy) + 2;
      for (let r = -Math.ceil(rows / 2); r <= Math.ceil(rows / 2); r++) {
        const xOff = Math.abs(r) % 2 === 1 ? dx * 0.5 : 0;
        for (let c = -Math.ceil(cols / 2); c <= Math.ceil(cols / 2); c++) {
          const cx = c * dx + xOff;
          const cy = r * dy;
          const w = Math.max(4, dx * 0.44 - web * 0.4);
          const h = Math.max(3, dy * 0.42 - web * 0.35);
          shapes.push(closePoly([
            { x: cx, y: cy - h * 0.35 },
            { x: cx + w * 0.14, y: cy - h * 0.8 },
            { x: cx + w * 0.25, y: cy - h * 0.25 },
            { x: cx + w * 0.6, y: cy - h * 0.75 },
            { x: cx + w, y: cy - h * 0.15 },
            { x: cx + w * 0.72, y: cy + h * 0.45 },
            { x: cx + w * 0.45, y: cy + h * 0.18 },
            { x: cx + w * 0.2, y: cy + h * 0.65 },
            { x: cx, y: cy + h * 0.9 },
            { x: cx - w * 0.2, y: cy + h * 0.65 },
            { x: cx - w * 0.45, y: cy + h * 0.18 },
            { x: cx - w * 0.72, y: cy + h * 0.45 },
            { x: cx - w, y: cy - h * 0.15 },
            { x: cx - w * 0.6, y: cy - h * 0.75 },
            { x: cx - w * 0.25, y: cy - h * 0.25 },
            { x: cx - w * 0.14, y: cy - h * 0.8 },
          ]));
        }
      }
      break;
    }

    case 'hilbert-curve': {
      // Order-4 Hilbert space-filling curve scaled to cover span
      const order = 4;
      const n = 1 << order; // 16x16 = 256 points
      const total = n * n;
      const maxDim = Math.max(spanW, spanH) * 1.05;
      const pts: Point2D[] = [];
      for (let d = 0; d < total; d++) {
        let t = d;
        let x = 0;
        let y = 0;
        for (let s = 1; s < n; s <<= 1) {
          const rx = 1 & (t >> 1);
          const ry = 1 & (t ^ rx);
          if (ry === 0) {
            if (rx === 1) {
              x = s - 1 - x;
              y = s - 1 - y;
            }
            const tmp = x;
            x = y;
            y = tmp;
          }
          x += s * rx;
          y += s * ry;
          t >>= 2;
        }
        pts.push({
          x: ((x + 0.5) / n - 0.5) * maxDim,
          y: ((y + 0.5) / n - 0.5) * maxDim,
        });
      }
      shapes.push(openLine(pts));
      break;
    }

    default: {
      return generateRawPatternShapes('honeycomb', spanW, spanH, scale, webMm);
    }
  }

  return shapes;
}

function roleToLayerId(role: LayerRole): string {
  if (role === 'engrave') return 'layer-engrave';
  if (role === 'score') return 'layer-score';
  return 'layer-cut';
}

function stripClosingDup(pts: Point2D[]): Point2D[] {
  if (pts.length > 2) {
    const f = pts[0];
    const l = pts[pts.length - 1];
    if (Math.hypot(f.x - l.x, f.y - l.y) < 0.05) {
      return pts.slice(0, -1);
    }
  }
  return pts.slice();
}

function toClosedRingCoords(pts: Point2D[]): Ring {
  const open = stripClosingDup(pts);
  const ring: Ring = open.map((p) => [p.x, p.y]);
  if (ring.length >= 3) {
    const f = ring[0];
    const l = ring[ring.length - 1];
    if (Math.hypot(f[0] - l[0], f[1] - l[1]) > 1e-4) {
      ring.push([f[0], f[1]]);
    }
  }
  return ring;
}

function ringToPoints(ring: Ring): Point2D[] {
  return ring.map(([x, y]) => ({ x, y }));
}

function getBBox(pts: Point2D[]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

function getRingBBox(ring: Ring): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of ring) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

function simplifyClosedPoly(pts: Point2D[], tolMm = 0.35): Point2D[] {
  const open = stripClosingDup(pts);
  if (open.length <= 64) return open;
  const out: Point2D[] = [];
  for (let i = 0; i < open.length; i++) {
    const prev = out.length > 0 ? out[out.length - 1] : open[open.length - 1];
    const curr = open[i];
    const next = open[(i + 1) % open.length];
    if (out.length === 0) {
      out.push(curr);
      continue;
    }
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy);
    if (len < 0.01) continue;
    const dist = Math.abs((curr.x - prev.x) * dy - (curr.y - prev.y) * dx) / len;
    if (dist > tolMm || Math.hypot(curr.x - prev.x, curr.y - prev.y) > 8) {
      out.push(curr);
    }
  }
  return out.length >= 3 ? out : open;
}

function buildEdgeCapsulePolygon(a: Point2D, b: Point2D, r: number): Polygon {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) {
    const ring: Ring = [];
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      ring.push([a.x + Math.cos(ang) * r, a.y + Math.sin(ang) * r]);
    }
    ring.push([ring[0][0], ring[0][1]]);
    return [ring];
  }
  const fwd = Math.atan2(dy, dx);
  const ring: Ring = [];
  // Convex CCW stadium capsule: front half-cap around b, then rear half-cap around a
  for (let i = 0; i <= 4; i++) {
    const ang = fwd - Math.PI / 2 + (Math.PI * i) / 4;
    ring.push([b.x + Math.cos(ang) * r, b.y + Math.sin(ang) * r]);
  }
  for (let i = 0; i <= 4; i++) {
    const ang = fwd + Math.PI / 2 + (Math.PI * i) / 4;
    ring.push([a.x + Math.cos(ang) * r, a.y + Math.sin(ang) * r]);
  }
  ring.push([ring[0][0], ring[0][1]]);
  return [ring];
}

function buildExpandedRectPolygon(
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  pad: number
): Polygon {
  const x0 = minX - pad;
  const y0 = minY - pad;
  const x1 = maxX + pad;
  const y1 = maxY + pad;
  return [
    [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
      [x0, y0],
    ],
  ];
}

function pointInRing(x: number, y: number, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointInMultiPolygon(x: number, y: number, mp: MultiPolygon): boolean {
  for (const poly of mp) {
    if (poly.length === 0) continue;
    if (!pointInRing(x, y, poly[0])) continue;
    let inHole = false;
    for (let h = 1; h < poly.length; h++) {
      if (pointInRing(x, y, poly[h])) {
        inHole = true;
        break;
      }
    }
    if (!inHole) return true;
  }
  return false;
}

function segmentsIntersectParam(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number
): number | null {
  const rX = bx - ax;
  const rY = by - ay;
  const sX = dx - cx;
  const sY = dy - cy;
  const denom = rX * sY - rY * sX;
  if (Math.abs(denom) < 1e-10) return null;
  const qpx = cx - ax;
  const qpy = cy - ay;
  const t = (qpx * sY - qpy * sX) / denom;
  const u = (qpx * rY - qpy * rX) / denom;
  if (t > 1e-6 && t < 1 - 1e-6 && u >= -1e-6 && u <= 1 + 1e-6) {
    return t;
  }
  return null;
}

function segmentsProperlyCrossRing(pts: Point2D[], ring: Ring): boolean {
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    for (let j = 0; j < ring.length - 1; j++) {
      const c = ring[j];
      const d = ring[j + 1];
      if (segmentsIntersectParam(a.x, a.y, b.x, b.y, c[0], c[1], d[0], d[1]) !== null) {
        return true;
      }
    }
  }
  return false;
}

function clipPolylineToMultiPolygon(pts: Point2D[], mp: MultiPolygon): Point2D[][] {
  if (pts.length < 2 || mp.length === 0) return [];
  const allRings: Ring[] = [];
  for (const poly of mp) {
    for (const r of poly) {
      if (r.length >= 3) allRings.push(r);
    }
  }

  const out: Point2D[][] = [];
  let current: Point2D[] = [];

  const flush = () => {
    if (current.length >= 2) {
      let totalLen = 0;
      for (let i = 0; i < current.length - 1; i++) {
        totalLen += Math.hypot(current[i + 1].x - current[i].x, current[i + 1].y - current[i].y);
      }
      if (totalLen >= 1.5) out.push(current);
    }
    current = [];
  };

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const segMinX = Math.min(a.x, b.x);
    const segMaxX = Math.max(a.x, b.x);
    const segMinY = Math.min(a.y, b.y);
    const segMaxY = Math.max(a.y, b.y);

    const ts: number[] = [0, 1];
    for (const ring of allRings) {
      for (let j = 0; j < ring.length - 1; j++) {
        const cx = ring[j][0];
        const cy = ring[j][1];
        const dx = ring[j + 1][0];
        const dy = ring[j + 1][1];
        if (
          Math.max(cx, dx) < segMinX ||
          Math.min(cx, dx) > segMaxX ||
          Math.max(cy, dy) < segMinY ||
          Math.min(cy, dy) > segMaxY
        ) {
          continue;
        }
        const t = segmentsIntersectParam(a.x, a.y, b.x, b.y, cx, cy, dx, dy);
        if (t !== null) ts.push(t);
      }
    }
    ts.sort((u, v) => u - v);
    const uniqueTs: number[] = [ts[0]];
    for (let k = 1; k < ts.length; k++) {
      if (ts[k] - uniqueTs[uniqueTs.length - 1] > 1e-5) {
        uniqueTs.push(ts[k]);
      }
    }

    for (let k = 0; k < uniqueTs.length - 1; k++) {
      const t0 = uniqueTs[k];
      const t1 = uniqueTs[k + 1];
      const tm = (t0 + t1) / 2;
      const mx = a.x + (b.x - a.x) * tm;
      const my = a.y + (b.y - a.y) * tm;
      if (pointInMultiPolygon(mx, my, mp)) {
        const p0 = { x: a.x + (b.x - a.x) * t0, y: a.y + (b.y - a.y) * t0 };
        const p1 = { x: a.x + (b.x - a.x) * t1, y: a.y + (b.y - a.y) * t1 };
        const last = current[current.length - 1];
        if (!last || Math.hypot(last.x - p0.x, last.y - p0.y) > 0.05) {
          if (current.length > 0) flush();
          current.push(p0);
        }
        current.push(p1);
      } else {
        flush();
      }
    }
  }
  flush();
  return out;
}

/**
 * Generates clipped, laser-ready VectorPaths for a target panel according to PatternOverlayConfig.
 * Operates in the panel's canonical unrotated coordinate frame and clips strictly inside the
 * inset outer contour polygon while keeping structural cut holes/slots clear.
 */
export function generatePatternPathsForPanel(
  panel: CadPanel,
  config: PatternOverlayConfig
): VectorPath[] {
  if (!config.enabled || !config.targetPanelIds.includes(panel.id)) {
    return [];
  }

  const st = getPanelSheetTransform(panel);
  const margin = Math.max(4, Math.min(Math.min(st.origW, st.origH) * 0.35, config.marginMm));
  const hw = st.origW / 2;
  const hh = st.origH / 2;
  if (st.origW - margin * 2 < 8 || st.origH - margin * 2 < 8) return [];

  // Identify canonical outer contour and structural inner cut holes (excluding existing pattern paths)
  const baseCuts = panel.paths.filter(
    (p) => !p.ignored && p.role === 'cut' && p.closed && p.points.length >= 3 && p.source !== 'pattern'
  );
  const outerCandidates = baseCuts.filter((p) => !p.isHole);
  const searchPool = outerCandidates.length > 0 ? outerCandidates : baseCuts;
  let outerPath: VectorPath | null = null;
  let bestArea = -1;
  for (const cand of searchPool) {
    const a = polygonArea(cand.points);
    if (a > bestArea) {
      bestArea = a;
      outerPath = cand;
    }
  }

  const outerCanonRaw: Point2D[] = outerPath
    ? outerPath.points.map((pt) => toCanonicalPoint(pt, st))
    : [
        { x: -hw, y: -hh },
        { x: hw, y: -hh },
        { x: hw, y: hh },
        { x: -hw, y: hh },
        { x: -hw, y: -hh },
      ];
  const outerCanonSimp = simplifyClosedPoly(outerCanonRaw, 0.35);
  const outerRing = toClosedRingCoords(outerCanonSimp);
  if (outerRing.length < 4) return [];

  // Build exact safe interior MultiPolygon: outer - edge_capsules(margin) - structural_hole_keepouts
  const holePad = Math.max(2.6, config.webMm);
  const keepoutPolys: Polygon[] = [];
  for (let i = 0; i < outerCanonSimp.length; i++) {
    const a = outerCanonSimp[i];
    const b = outerCanonSimp[(i + 1) % outerCanonSimp.length];
    keepoutPolys.push(buildEdgeCapsulePolygon(a, b, margin));
  }

  for (const hp of baseCuts) {
    if (hp === outerPath) continue;
    const canonHole = hp.points.map((pt) => toCanonicalPoint(pt, st));
    const hb = getBBox(canonHole);
    if (hb.maxX - hb.minX < 0.5 && hb.maxY - hb.minY < 0.5) continue;
    keepoutPolys.push(buildExpandedRectPolygon(hb.minX, hb.minY, hb.maxX, hb.maxY, holePad));
  }

  let safeRegion: MultiPolygon;
  try {
    safeRegion =
      keepoutPolys.length > 0
        ? polygonClipping.difference([outerRing], ...keepoutPolys)
        : [[outerRing]];
  } catch {
    safeRegion = [
      buildExpandedRectPolygon(-hw + margin, -hh + margin, hw - margin, hh - margin, 0),
    ];
  }

  if (!safeRegion || safeRegion.length === 0) return [];

  // Compute tight bbox of safeRegion
  let sMinX = Infinity;
  let sMinY = Infinity;
  let sMaxX = -Infinity;
  let sMaxY = -Infinity;
  for (const poly of safeRegion) {
    if (poly.length === 0) continue;
    const rb = getRingBBox(poly[0]);
    if (rb.minX < sMinX) sMinX = rb.minX;
    if (rb.minY < sMinY) sMinY = rb.minY;
    if (rb.maxX > sMaxX) sMaxX = rb.maxX;
    if (rb.maxY > sMaxY) sMaxY = rb.maxY;
  }
  if (!Number.isFinite(sMinX) || sMaxX - sMinX < 6 || sMaxY - sMinY < 6) return [];

  const isSimpleSingleConvexOrRect = safeRegion.length === 1 && safeRegion[0].length === 1;
  const safeOuterRing = isSimpleSingleConvexOrRect ? safeRegion[0][0] : null;

  const diag = Math.hypot(sMaxX - sMinX, sMaxY - sMinY) + 24;
  const scale = Math.max(0.45, Math.min(2.6, config.zoomPct / 100));
  const rad = (config.angleDeg * Math.PI) / 180;

  const rawShapes = generateRawPatternShapes(config.patternId, diag, diag, scale, config.webMm);
  const out: VectorPath[] = [];
  const layerId = roleToLayerId(config.role);

  let idx = 0;
  for (const shape of rawShapes) {
    const transformed = shape.points.map((pt) => rotatePoint(pt, 0, 0, rad));
    const tb = getBBox(transformed);
    if (tb.maxX < sMinX || tb.minX > sMaxX || tb.maxY < sMinY || tb.minY > sMaxY) {
      continue;
    }

    if (shape.closed) {
      // Fast-accept if strictly inside single-ring safeRegion without touching boundary
      if (
        safeOuterRing &&
        tb.minX > sMinX + 0.05 &&
        tb.maxX < sMaxX - 0.05 &&
        tb.minY > sMinY + 0.05 &&
        tb.maxY < sMaxY - 0.05 &&
        transformed.every((pt) => pointInRing(pt.x, pt.y, safeOuterRing)) &&
        !segmentsProperlyCrossRing(transformed, safeOuterRing)
      ) {
        if (polygonArea(transformed) >= 1.5 && tb.maxX - tb.minX >= 1.1 && tb.maxY - tb.minY >= 1.1) {
          out.push({
            id: `${panel.id}-pat-${config.patternId}-${idx++}`,
            layerId,
            role: config.role,
            points: transformed.map((pt) => fromCanonicalPoint(pt, st)),
            closed: true,
            isHole: config.role === 'cut',
            source: 'pattern',
          });
        }
        continue;
      }

      const shapeRing = toClosedRingCoords(transformed);
      if (shapeRing.length < 4) continue;
      let clippedMP: MultiPolygon;
      try {
        clippedMP = polygonClipping.intersection([shapeRing], safeRegion);
      } catch {
        continue;
      }

      for (const poly of clippedMP) {
        if (poly.length === 0) continue;
        const pts = ringToPoints(poly[0]);
        if (pts.length < 4 || polygonArea(pts) < 1.5) continue;
        const pb = getBBox(pts);
        if (pb.maxX - pb.minX < 1.1 || pb.maxY - pb.minY < 1.1) continue;
        out.push({
          id: `${panel.id}-pat-${config.patternId}-${idx++}`,
          layerId,
          role: config.role,
          points: pts.map((pt) => fromCanonicalPoint(pt, st)),
          closed: true,
          isHole: config.role === 'cut',
          source: 'pattern',
        });
      }
    } else {
      const chains = clipPolylineToMultiPolygon(transformed, safeRegion);
      for (const chain of chains) {
        if (chain.length < 2) continue;
        out.push({
          id: `${panel.id}-pat-${config.patternId}-${idx++}`,
          layerId,
          role: config.role,
          points: chain.map((pt) => fromCanonicalPoint(pt, st)),
          closed: false,
          isHole: false,
          source: 'pattern',
          label: 'open-pattern-slit',
        });
      }
    }
  }

  return out;
}

/**
 * Generates SVG preview shapes (`{ d, closed }`) inside a 120×76 viewBox for the Pattern Picker modal
 * and Design Studio preview card.
 */
export function buildPatternPreviewShapes(
  patternId: string
): Array<{ d: string; closed: boolean }> {
  const def = PATTERN_CATALOG.find((p) => p.id === patternId);
  const raw = generateRawPatternShapes(patternId, 114, 70, 0.72, def?.defaultWebMm ?? 1.8);
  const result: Array<{ d: string; closed: boolean }> = [];

  for (const shape of raw) {
    const shifted = shape.points.map((pt) => ({ x: pt.x + 60, y: pt.y + 38 }));
    if (shape.closed) {
      const clipped = clipPolygonToRect(shifted, 4, 4, 116, 72);
      if (clipped.length < 4 || polygonArea(clipped) < 1.0) continue;
      const d =
        clipped
          .map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
          .join(' ') + ' Z';
      result.push({ d, closed: true });
    } else {
      const chains = clipPolylineToRect(shifted, 4, 4, 116, 72);
      for (const chain of chains) {
        if (chain.length < 2) continue;
        const d = chain
          .map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
          .join(' ');
        result.push({ d, closed: false });
      }
    }
  }
  return result;
}

/**
 * Backward-compatible helper returning only path `d` strings.
 */
export function buildPatternPreviewPaths(patternId: string): string[] {
  return buildPatternPreviewShapes(patternId).map((s) => s.d);
}

/**
 * Creates a standalone decorative CAD panel (Plaque, Mandala Circle, Hex Coaster, Lamp Side,
 * Flexible Living-Hinge Sheet, or Decorative Arch) so patterns can be applied in ANY situation —
 * not just on parametric boxes!
 */
export function createStandalonePatternPanel(
  preset: StandalonePanelPreset,
  widthMm: number,
  heightMm: number
): CadPanel {
  const w = Math.max(40, Math.min(390, Math.round(widthMm)));
  const h = Math.max(40, Math.min(390, Math.round(heightMm)));
  const id = `panel-free-${preset}-${Date.now().toString(36)}`;
  let label = 'Placa Decorativa';
  let outerPts: Point2D[] = [];

  if (preset === 'circle-mandala') {
    label = `Mandala Ø${w}mm`;
    const r = Math.min(w, h) / 2;
    const cx = w / 2;
    const cy = h / 2;
    outerPts = makeRegularPolygon(cx, cy, r, 48, 0).points;
  } else if (preset === 'hex-coaster') {
    label = `Porta-Copos Hex ${w}mm`;
    const r = Math.min(w, h) / 2;
    outerPts = makeRegularPolygon(w / 2, h / 2, r, 6, 0).points;
  } else if (preset === 'arch-decor') {
    label = `Arco Decorativo ${w}×${h}mm`;
    const r = w / 2;
    const archCenterY = r;
    const topArc = makeArcPoints(w / 2, archCenterY, r, Math.PI, Math.PI * 2, 24);
    outerPts = [
      { x: 0, y: h },
      ...topArc,
      { x: w, y: h },
      { x: 0, y: h },
    ];
  } else if (preset === 'lamp-panel') {
    label = `Painel Luminária ${w}×${h}mm`;
    outerPts = makeRoundedRect(w / 2, h / 2, w, h, 3).points;
  } else if (preset === 'flex-hinge-sheet') {
    label = `Chapa Dobrável ${w}×${h}mm`;
    outerPts = makeRoundedRect(w / 2, h / 2, w, h, 2).points;
  } else {
    label = `Placa Decorativa ${w}×${h}mm`;
    outerPts = makeRoundedRect(w / 2, h / 2, w, h, 4).points;
  }

  return {
    id,
    label,
    widthMm: w,
    heightMm: h,
    nestedX: 16,
    nestedY: 16,
    sheetIndex: 0,
    paths: [
      {
        id: `${id}-outer`,
        layerId: 'layer-cut',
        role: 'cut',
        points: outerPts,
        closed: true,
        isHole: false,
      },
    ],
  };
}
