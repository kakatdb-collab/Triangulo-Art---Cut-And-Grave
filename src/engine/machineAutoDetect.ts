import { DEFAULT_MACHINES } from '../data/presets';
import {
  DetectedHardwareInfo,
  EquipmentType,
  MachineProfile,
  PostProcessorId,
} from '../types/cad';

interface UsbChipSignature {
  chipName: string;
  likelyBoards: string;
}

const USB_VID_MAP: Record<number, UsbChipSignature> = {
  0x1a86: {
    chipName: 'WCH CH340 / CH341 USB-Serial',
    likelyBoards: 'TwoTrees MKS DLC32, Sculpfun, Atomstack, CNC 3018',
  },
  0x10c4: {
    chipName: 'Silicon Labs CP210x UART',
    likelyBoards: 'ESP32 / MKS DLC32 / Ortur / FluidNC',
  },
  0x0403: {
    chipName: 'FTDI FT232R USB-UART',
    likelyBoards: 'Controladoras CNC / GRBL Profissionais',
  },
  0x303a: {
    chipName: 'Espressif ESP32-S2/S3 Native USB',
    likelyBoards: 'FluidNC / grblHAL / Laser moderno',
  },
  0x2341: {
    chipName: 'Arduino Official USB',
    likelyBoards: 'GRBL 1.1h (Arduino Uno/Nano CNC Shield)',
  },
  0x0483: {
    chipName: 'STMicroelectronics STM32 Virtual COM',
    likelyBoards: 'Ortur Laser Master / Creality Falcon / grblHAL',
  },
  0x2e8a: {
    chipName: 'Raspberry Pi RP2040',
    likelyBoards: 'grblHAL RP2040 CNC/Laser',
  },
  0x1d50: {
    chipName: 'OpenMoko / Open-Source CNC',
    likelyBoards: 'Smoothieware / grblHAL',
  },
};

export function identifyUsbChip(vid?: number, pid?: number): string {
  if (!vid) return 'Porta Serial USB (VID não informado pelo SO)';
  const match = USB_VID_MAP[vid];
  const hexVid = `0x${vid.toString(16).toUpperCase().padStart(4, '0')}`;
  const hexPid = pid ? `:0x${pid.toString(16).toUpperCase().padStart(4, '0')}` : '';
  if (match) {
    return `${match.chipName} (${hexVid}${hexPid})`;
  }
  return `Dispositivo USB Serial (${hexVid}${hexPid})`;
}

/**
 * Parses GRBL / grblHAL / FluidNC / Marlin responses from `$I` and `$$` to identify:
 * - Firmware & version
 * - Machine manufacturer / model signature
 * - Active tool mode: Laser ($32=1) vs CNC Spindle ($32=0)
 * - Exact bed travel ($130 X, $131 Y, $132 Z) and S-Max ($30)
 */
export function parseGrblProbeResponses(params: {
  rawLines: string[];
  usbVendorId?: number;
  usbProductId?: number;
  portLabel: string;
}): DetectedHardwareInfo {
  const { rawLines, usbVendorId, usbProductId, portLabel } = params;
  const usbChipName = identifyUsbChip(usbVendorId, usbProductId);
  const joined = rawLines.join('\n');
  const lower = joined.toLowerCase();

  let firmwareName: string | undefined;
  let firmwareVersion: string | undefined;
  let buildInfoRaw: string | undefined;
  let laserModeEnabled: boolean | undefined;
  let sMax: number | undefined;
  let bedWidthMm: number | undefined;
  let bedHeightMm: number | undefined;
  let zTravelMm: number | undefined;

  for (const rawLine of rawLines) {
    const line = rawLine.trim();
    if (!line) continue;

    // Parse [VER:...] or [OPT:...] or FluidNC / Grbl banner
    if (line.startsWith('[VER:') || line.startsWith('[OPT:') || line.startsWith('[MSG:')) {
      buildInfoRaw = buildInfoRaw ? `${buildInfoRaw} ${line}` : line;
    }

    const grblVer = line.match(/grbl(?:hal)?\s*([0-9]+\.[0-9]+[a-z0-9.]*)/i);
    if (grblVer) {
      firmwareName = line.toLowerCase().includes('grblhal') ? 'grblHAL' : 'GRBL';
      firmwareVersion = grblVer[1];
    } else if (line.toLowerCase().includes('fluidnc')) {
      firmwareName = 'FluidNC';
      const fVer = line.match(/v?([0-9]+\.[0-9]+[a-z0-9.-]*)/i);
      if (fVer) firmwareVersion = fVer[1];
    } else if (line.toLowerCase().includes('marlin')) {
      firmwareName = 'Marlin';
    }

    // Parse EEPROM settings ($30, $32, $130, $131, $132)
    const eepromRegex = /\$(\d+)=([0-9]+(?:\.[0-9]+)?)/g;
    let m: RegExpExecArray | null;
    while ((m = eepromRegex.exec(line)) !== null) {
      const code = parseInt(m[1], 10);
      const val = parseFloat(m[2]);
      if (!Number.isFinite(val)) continue;
      if (code === 30) sMax = Math.round(val);
      if (code === 32) laserModeEnabled = val >= 1;
      if (code === 130) bedWidthMm = Math.round(val);
      if (code === 131) bedHeightMm = Math.round(val);
      if (code === 132) zTravelMm = Math.round(val);
    }
  }

  // Identify Machine Brand/Model from firmware strings & bed travel
  let detectedModelName: string | undefined;
  let matchedPresetId: string | undefined;
  let equipmentType: EquipmentType = laserModeEnabled === false ? 'cnc-spindle' : 'diode';

  if (lower.includes('ttc450') || lower.includes('ttc 450') || lower.includes('twotrees')) {
    detectedModelName =
      laserModeEnabled === false
        ? 'TwoTrees TTC 450 Pro (Modo CNC Spindle)'
        : 'TwoTrees TTC 450 Pro (Modo Laser)';
    matchedPresetId = laserModeEnabled === false ? 'cnc-router-spindle' : 'twotrees-ttc450-tc20';
    equipmentType = laserModeEnabled === false ? 'cnc-spindle' : 'hybrid';
  } else if (lower.includes('ortur')) {
    detectedModelName = 'Ortur Laser Master';
    matchedPresetId = 'sculpfun-ortur-20w';
    equipmentType = 'diode';
  } else if (lower.includes('sculpfun')) {
    detectedModelName = 'Sculpfun Laser';
    matchedPresetId = 'sculpfun-ortur-20w';
    equipmentType = 'diode';
  } else if (lower.includes('atomstack')) {
    detectedModelName = 'Atomstack Laser';
    matchedPresetId = 'sculpfun-ortur-20w';
    equipmentType = 'diode';
  } else if (lower.includes('falcon') || lower.includes('creality')) {
    detectedModelName = 'Creality Falcon';
    matchedPresetId = 'creality-falcon-10w';
    equipmentType = 'diode';
  } else if (lower.includes('xtool') || lower.includes('makeblock')) {
    detectedModelName = 'xTool Laser';
    matchedPresetId = 'creality-falcon-10w';
    equipmentType = 'diode';
  } else if (lower.includes('dlc32') || lower.includes('mks')) {
    detectedModelName =
      bedWidthMm && bedWidthMm >= 450
        ? 'Controladora MKS DLC32 (estilo TTC 450)'
        : 'Controladora MKS DLC32';
    matchedPresetId =
      laserModeEnabled === false
        ? 'cnc-router-spindle'
        : bedWidthMm && bedWidthMm >= 450
          ? 'twotrees-ttc450-tc20'
          : 'sculpfun-ortur-20w';
    equipmentType =
      laserModeEnabled === false
        ? 'cnc-spindle'
        : zTravelMm && zTravelMm >= 40
          ? 'hybrid'
          : 'diode';
  } else if (bedWidthMm && bedHeightMm) {
    if (bedWidthMm >= 450 && bedHeightMm >= 450 && (zTravelMm ?? 0) >= 50) {
      detectedModelName = `CNC / Laser Híbrida (${bedWidthMm}×${bedHeightMm} mm)`;
      matchedPresetId = laserModeEnabled === false ? 'cnc-router-spindle' : 'twotrees-ttc450-tc20';
      equipmentType = laserModeEnabled === false ? 'cnc-spindle' : 'hybrid';
    } else if (bedWidthMm <= 320 && bedHeightMm <= 220 && laserModeEnabled === false) {
      detectedModelName = `CNC Router 3018 (${bedWidthMm}×${bedHeightMm} mm)`;
      matchedPresetId = 'cnc-router-spindle';
      equipmentType = 'cnc-spindle';
    } else {
      detectedModelName = `${firmwareName || 'GRBL'} ${
        laserModeEnabled === false ? 'CNC' : 'Laser'
      } (${bedWidthMm}×${bedHeightMm} mm)`;
      matchedPresetId = laserModeEnabled === false ? 'cnc-router-spindle' : 'sculpfun-ortur-20w';
    }
  }

  const hasFirmwareData = Boolean(firmwareName || laserModeEnabled !== undefined || bedWidthMm);
  const status: DetectedHardwareInfo['status'] = hasFirmwareData ? 'detected' : 'partial';

  const modeText =
    laserModeEnabled === true
      ? 'Laser ativo ($32=1)'
      : laserModeEnabled === false
        ? 'CNC Spindle ativo ($32=0)'
        : 'Modo Laser/CNC não informado';

  const bedText =
    bedWidthMm && bedHeightMm
      ? `Mesa ${bedWidthMm}×${bedHeightMm}${zTravelMm ? `×${zTravelMm}` : ''} mm`
      : 'Dimensões da mesa não retornadas';

  const summary = hasFirmwareData
    ? `Identificado: ${detectedModelName || firmwareName || 'Máquina GRBL'} · ${modeText} · ${bedText}. Confirme a potência real do módulo (${
        equipmentType === 'cnc-spindle' ? 'Spindle W' : 'Laser W'
      }).`
    : `Porta USB detectada (${usbChipName}), mas a placa não respondeu ao $I/$$. Selecione o modelo e a potência do laser abaixo.`;

  return {
    status,
    detectedAt: new Date().toISOString(),
    portLabel,
    usbVendorId,
    usbProductId,
    usbChipName,
    firmwareName,
    firmwareVersion,
    buildInfoRaw,
    detectedModelName,
    matchedPresetId,
    equipmentType,
    laserModeEnabled,
    sMax,
    bedWidthMm,
    bedHeightMm,
    zTravelMm,
    // GRBL UART protocol cannot electrically query optical laser wattage (5W/10W/20W/40W)
    needsWattageConfirmation: true,
    summary,
    rawLines: rawLines.slice(0, 40),
  };
}

/**
 * Merges auto-detected USB/EEPROM parameters + user-confirmed laser wattage into a clean MachineProfile.
 */
export function buildMachineProfileFromSetup(input: {
  baseMachine: MachineProfile;
  name: string;
  equipmentType: EquipmentType;
  laserPowerWatts: number;
  bedWidthMm: number;
  bedHeightMm: number;
  zTravelMm: number;
  airAssist: boolean;
  sMax?: number;
  firmwareName?: string;
}): MachineProfile {
  const postProcessor: PostProcessorId =
    input.firmwareName === 'grblHAL'
      ? 'grblhal'
      : input.firmwareName === 'FluidNC'
        ? 'fluidnc'
        : input.firmwareName === 'Marlin'
          ? 'marlin'
          : input.baseMachine.postProcessor;

  const isCnc = input.equipmentType === 'cnc-spindle';
  const moduleName = isCnc
    ? `Spindle CNC ${input.laserPowerWatts}W`
    : input.equipmentType === 'co2'
      ? `Tubo CO2 ${input.laserPowerWatts}W (10600 nm)`
      : `Módulo Laser Diodo ${input.laserPowerWatts}W (450 nm)`;

  const matchingPreset = DEFAULT_MACHINES.find(
    (m) => m.name.toLowerCase() === input.name.trim().toLowerCase()
  );

  return {
    ...(matchingPreset ?? input.baseMachine),
    id: matchingPreset ? matchingPreset.id : `custom-${Date.now()}`,
    name: input.name.trim() || input.baseMachine.name,
    moduleName,
    equipmentType: input.equipmentType,
    laserMode: !isCnc,
    laserPowerWatts: Math.max(1, input.laserPowerWatts),
    bedWidthMm: Math.max(80, Math.round(input.bedWidthMm)),
    bedHeightMm: Math.max(80, Math.round(input.bedHeightMm)),
    zTravelMm: Math.max(0, Math.round(input.zTravelMm)),
    airAssist: isCnc ? false : input.airAssist,
    sMax: input.sMax ?? (isCnc ? 12000 : 1000),
    postProcessor,
    isCustom: !matchingPreset,
  };
}
