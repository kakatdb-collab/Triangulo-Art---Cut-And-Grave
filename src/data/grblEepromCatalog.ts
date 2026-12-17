import { GrblMacro, MachineProfile } from '../types/cad';

export type EepromCategory =
  | 'Laser & Spindle'
  | 'Dimensões da Mesa'
  | 'Velocidade & Aceleração'
  | 'Calibração (Passos/mm)'
  | 'Limites & Homing'
  | 'Motores & Sinais';

export interface GrblEepromSpec {
  code: number;
  name: string;
  unit: string;
  category: EepromCategory;
  description: string;
  isBool?: boolean;
  recommendedLaser?: string;
}

export const GRBL_EEPROM_CATALOG: GrblEepromSpec[] = [
  // Laser & Spindle
  {
    code: 30,
    name: 'Potência Máxima do Laser (S-Max)',
    unit: 'RPM/PWM',
    category: 'Laser & Spindle',
    description: 'Valor máximo de S para 100% de potência. Deve coincidir com o S-Max do software (geralmente 1000).',
    recommendedLaser: '1000',
  },
  {
    code: 31,
    name: 'Potência Mínima do Laser (S-Min)',
    unit: 'RPM/PWM',
    category: 'Laser & Spindle',
    description: 'Valor mínimo de S quando o laser está apagado. Em máquinas laser sempre deve ser 0.',
    recommendedLaser: '0',
  },
  {
    code: 32,
    name: 'Modo Laser (M4 Dinâmico)',
    unit: '0 ou 1',
    category: 'Laser & Spindle',
    description: 'Ativa (1) o controle dinâmico de potência nas curvas (M4) e evita queimaduras nos cantos. Use 0 para fresa CNC.',
    isBool: true,
    recommendedLaser: '1',
  },

  // Dimensões da Mesa
  {
    code: 130,
    name: 'Curso Máximo Eixo X (Largura da Mesa)',
    unit: 'mm',
    category: 'Dimensões da Mesa',
    description: 'Largura máxima útil da área de trabalho no eixo X para Soft Limits ($20).',
  },
  {
    code: 131,
    name: 'Curso Máximo Eixo Y (Profundidade)',
    unit: 'mm',
    category: 'Dimensões da Mesa',
    description: 'Profundidade máxima útil da área de trabalho no eixo Y para Soft Limits ($20).',
  },
  {
    code: 132,
    name: 'Curso Máximo Eixo Z (Altura)',
    unit: 'mm',
    category: 'Dimensões da Mesa',
    description: 'Curso máximo vertical do eixo Z motorizado (ex: 80mm na TTC 450 Pro).',
  },

  // Velocidade & Aceleração
  {
    code: 110,
    name: 'Velocidade Máxima Eixo X',
    unit: 'mm/min',
    category: 'Velocidade & Aceleração',
    description: 'Limite máximo de deslocamento rápido (G0) e avanço no eixo X.',
  },
  {
    code: 111,
    name: 'Velocidade Máxima Eixo Y',
    unit: 'mm/min',
    category: 'Velocidade & Aceleração',
    description: 'Limite máximo de deslocamento rápido (G0) e avanço no eixo Y.',
  },
  {
    code: 112,
    name: 'Velocidade Máxima Eixo Z',
    unit: 'mm/min',
    category: 'Velocidade & Aceleração',
    description: 'Velocidade máxima de subida e descida do eixo Z.',
  },
  {
    code: 120,
    name: 'Aceleração Eixo X',
    unit: 'mm/s²',
    category: 'Velocidade & Aceleração',
    description: 'Define quão rápido o cabeçote acelera no X. Muito alto causa perda de passos; muito baixo aumenta overscan.',
  },
  {
    code: 121,
    name: 'Aceleração Eixo Y',
    unit: 'mm/s²',
    category: 'Velocidade & Aceleração',
    description: 'Aceleração do pórtico no eixo Y (geralmente menor ou igual ao X por ter mais massa).',
  },
  {
    code: 122,
    name: 'Aceleração Eixo Z',
    unit: 'mm/s²',
    category: 'Velocidade & Aceleração',
    description: 'Aceleração do eixo Z ao trocar passes de foco.',
  },

  // Calibração
  {
    code: 100,
    name: 'Passos por mm — Eixo X',
    unit: 'steps/mm',
    category: 'Calibração (Passos/mm)',
    description: 'Calibração dimensional do eixo X. Ajuste se um quadrado de 100mm sair com tamanho diferente.',
  },
  {
    code: 101,
    name: 'Passos por mm — Eixo Y',
    unit: 'steps/mm',
    category: 'Calibração (Passos/mm)',
    description: 'Calibração dimensional do eixo Y. Garante círculos perfeitos e encaixes precisos.',
  },
  {
    code: 102,
    name: 'Passos por mm — Eixo Z',
    unit: 'steps/mm',
    category: 'Calibração (Passos/mm)',
    description: 'Passos por milímetro do fuso Z (ex: 800 steps/mm em fusos T8).',
  },

  // Limites & Homing
  {
    code: 20,
    name: 'Limites por Software (Soft Limits)',
    unit: '0 ou 1',
    category: 'Limites & Homing',
    description: 'Bloqueia comandos que tentem sair de $130/$131/$132 antes de bater na estrutura. Requer Homing ($22=1).',
    isBool: true,
  },
  {
    code: 21,
    name: 'Chaves Fim de Curso (Hard Limits)',
    unit: '0 ou 1',
    category: 'Limites & Homing',
    description: 'Para imediatamente a máquina em Alarm:1 se algum sensor físico de fim de curso for acionado.',
    isBool: true,
  },
  {
    code: 22,
    name: 'Ciclo de Homing ($H)',
    unit: '0 ou 1',
    category: 'Limites & Homing',
    description: 'Habilita o comando $H para zerar a máquina nas chaves de fim de curso ao ligar.',
    isBool: true,
  },
  {
    code: 23,
    name: 'Direção do Homing (Máscara)',
    unit: 'máscara 0–7',
    category: 'Limites & Homing',
    description: 'Inverte o canto onde a máquina busca o zero (0=X+Y+, 1=X-Y+, 2=X+Y-, 3=X-Y- frontal esquerdo).',
  },
  {
    code: 24,
    name: 'Velocidade Fina do Homing',
    unit: 'mm/min',
    category: 'Limites & Homing',
    description: 'Velocidade lenta de segundo toque na chave de fim de curso para máxima repetibilidade.',
  },
  {
    code: 25,
    name: 'Velocidade de Busca do Homing',
    unit: 'mm/min',
    category: 'Limites & Homing',
    description: 'Velocidade inicial de deslocamento até encontrar os fins de curso.',
  },
  {
    code: 26,
    name: 'Debounce do Fim de Curso',
    unit: 'ms',
    category: 'Limites & Homing',
    description: 'Tempo em milissegundos para filtrar ruído elétrico nos interruptores de limite.',
  },
  {
    code: 27,
    name: 'Afastamento Pós-Homing (Pull-off)',
    unit: 'mm',
    category: 'Limites & Homing',
    description: 'Distância que o cabeçote recua após acionar o fim de curso para liberar a chave.',
  },

  // Motores & Sinais
  {
    code: 0,
    name: 'Pulso de Passo (Step Pulse)',
    unit: 'µs',
    category: 'Motores & Sinais',
    description: 'Largura do pulso enviado aos drivers de passo (padrão 10 µs).',
  },
  {
    code: 1,
    name: 'Atraso de Repouso dos Motores',
    unit: 'ms',
    category: 'Motores & Sinais',
    description: 'Tempo antes de desenergizar motores parados. Use 255 para manter sempre travados com torque.',
  },
  {
    code: 2,
    name: 'Inverter Pulso de Passo (Máscara)',
    unit: 'máscara 0–7',
    category: 'Motores & Sinais',
    description: 'Inverte polaridade elétrica do sinal STEP nos eixos X/Y/Z.',
  },
  {
    code: 3,
    name: 'Inverter Direção dos Eixos (Máscara)',
    unit: 'máscara 0–7',
    category: 'Motores & Sinais',
    description: 'Inverte o sentido físico de movimento dos motores (bit 0=X, bit 1=Y, bit 2=Z).',
  },
  {
    code: 4,
    name: 'Inverter Pino Enable dos Drivers',
    unit: '0 ou 1',
    category: 'Motores & Sinais',
    description: 'Altera lógica ativa alta/baixa do pino EN dos drivers de motor.',
    isBool: true,
  },
  {
    code: 5,
    name: 'Inverter Pinos de Fim de Curso',
    unit: '0 ou 1',
    category: 'Motores & Sinais',
    description: 'Use 0 para chaves NA (Normalmente Abertas) ou 1 para chaves NF (Normalmente Fechadas).',
    isBool: true,
  },
  {
    code: 10,
    name: 'Relatório de Status (?)',
    unit: 'máscara',
    category: 'Motores & Sinais',
    description: 'Define se o GRBL reporta MPos ou WPos (1 = MPos + buffer, padrão para senders CNC/Laser).',
  },
  {
    code: 11,
    name: 'Desvio de Junção (Junction Deviation)',
    unit: 'mm',
    category: 'Motores & Sinais',
    description: 'Controla suavidade de curvas fechadas no planejador de trajetória (padrão 0.010 mm).',
  },
  {
    code: 12,
    name: 'Tolerância de Arco',
    unit: 'mm',
    category: 'Motores & Sinais',
    description: 'Precisão da segmentação de arcos G2/G3 (padrão 0.002 mm).',
  },
  {
    code: 13,
    name: 'Reportar em Polegadas',
    unit: '0 ou 1',
    category: 'Motores & Sinais',
    description: 'Mantenha em 0 para sempre reportar coordenadas em milímetros (mm).',
    isBool: true,
  },
];

export function buildDefaultVirtualEeprom(machine: MachineProfile): Record<number, number> {
  return {
    0: 10,
    1: 255,
    2: 0,
    3: 0,
    4: 0,
    5: 0,
    10: 1,
    11: 0.01,
    12: 0.002,
    13: 0,
    20: 1,
    21: 1,
    22: 1,
    23: 3,
    24: 100,
    25: 1500,
    26: 250,
    27: 2,
    30: machine.sMax,
    31: 0,
    32: machine.laserMode ? 1 : 0,
    100: 80,
    101: 80,
    102: 800,
    110: machine.rapidSpeedMmMin,
    111: machine.rapidSpeedMmMin,
    112: 600,
    120: machine.accelMmS2,
    121: machine.accelMmS2,
    122: 150,
    130: machine.bedWidthMm,
    131: machine.bedHeightMm,
    132: Math.max(0, machine.zTravelMm),
  };
}

export function buildDefaultGrblMacros(machine: MachineProfile): GrblMacro[] {
  const focusS = Math.max(5, Math.round(machine.sMax * 0.015));
  const parkX = Math.max(0, Math.round(machine.bedWidthMm - 10));
  const parkY = Math.max(0, Math.round(machine.bedHeightMm - 10));
  return [
    {
      id: 'macro-focus-pulse',
      name: 'Foco (Mira 1.5%)',
      description: 'Aciona feixe guia fraco por 3s para ajustar altura focal sem queimar o material.',
      gcode: `G21\nM3 S${focusS}\nG4 P3\nM5`,
      color: 'amber',
      builtin: true,
    },
    {
      id: 'macro-park',
      name: 'Estacionar Mesa',
      description: 'Desliga laser e afasta cabeçote para liberar a retirada da chapa.',
      gcode: `M5\nM9\nG90\nG0 X${parkX} Y${parkY}`,
      color: 'sky',
      builtin: true,
    },
    {
      id: 'macro-air-on',
      name: 'Air Assist ON (M8)',
      description: 'Liga o compressor / válvula solenoide de ar auxiliar.',
      gcode: 'M8',
      color: 'emerald',
      builtin: true,
    },
    {
      id: 'macro-air-off',
      name: 'Air Assist OFF (M9)',
      description: 'Desliga o compressor / válvula de ar auxiliar.',
      gcode: 'M9',
      color: 'accent',
      builtin: true,
    },
    {
      id: 'macro-unlock',
      name: 'Limpar Alarme ($X)',
      description: 'Desbloqueia estado Alarm do GRBL e garante laser desligado.',
      gcode: '$X\nM5',
      color: 'rose',
      builtin: true,
    },
  ];
}
