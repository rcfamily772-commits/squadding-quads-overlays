const positions = ['up', 'mid', 'down'];
const states = ['on', 'off'];
const reserved = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;

function requireValue(condition, message) {
  if (!condition) throw new Error(message);
}

function numberInRange(value, high, label) {
  const n = Number(value);
  requireValue(Number.isInteger(n) && n >= 1 && n <= high, 'Choose a valid ' + label + '.');
  return n;
}

export function isModelRoute(kind, method) {
  return ['switch', 'logical', 'mode', 'load', 'pot'].includes(kind) ||
    (['arm', 'disarm'].includes(kind) && method === 'auto');
}

export function makeRoute(fields, packFolder, row) {
  requireValue(/^[a-z]{2}$/.test(packFolder), 'Choose a radio voice language.');
  const base = ['SOUNDS', packFolder];
  const kind = fields.kind;
  let filename;
  let dirs = base;
  let modelName;
  if (isModelRoute(kind, fields.method)) {
    modelName = fields.model.trim();
    requireValue(modelName, 'Enter the model name as shown on the radio.');
    requireValue(modelName.length <= 15 && !/[<>:"/\\|?*\x00-\x1f]/.test(modelName) &&
      !/[.]$/.test(modelName) && !reserved.test(modelName) && !/^(SYSTEM|SCRIPTS)$/i.test(modelName),
      'Use the exact model name, up to 15 characters, that can form an SD folder.');
    dirs = [...base, modelName.replaceAll(' ', '_')];
    if (['arm', 'disarm', 'switch'].includes(kind)) {
      const id = fields.switchId.trim().toUpperCase();
      requireValue(/^[A-Z][A-Z0-9]{0,5}$/.test(id), 'Enter the original switch ID shown by the radio.');
      requireValue(positions.includes(fields.position), 'Choose the switch position that triggers the callout.');
      filename = id + '-' + fields.position;
    } else if (kind === 'logical') {
      requireValue(states.includes(fields.logicState), 'Choose the logical switch state.');
      filename = 'L' + numberInRange(fields.logic, 64, 'logical switch') + '-' + fields.logicState;
    } else if (kind === 'mode') {
      const mode = fields.flightMode.trim();
      requireValue(mode && mode.length <= 10 && !/[\s<>:"/\\|?*\x00-\x1f]/.test(mode),
        'Use the named flight mode exactly as on the radio, without spaces (up to 10 characters).');
      requireValue(states.includes(fields.modeState), 'Choose when the mode plays.');
      filename = mode + '-' + fields.modeState;
    } else if (kind === 'pot') {
      filename = 'S' + numberInRange(fields.pot, 9, 'pot') + numberInRange(fields.step, 6, 'pot position');
    } else {
      filename = 'name';
    }
    filename += '.wav';
  } else if (['arm', 'disarm'].includes(kind)) {
    filename = kind === 'arm' ? 'armed.wav' : 'disarm.wav';
  } else if (kind === 'custom') {
    const stem = fields.custom.trim();
    requireValue(/^[a-z0-9_-]{1,8}$/i.test(stem) && !reserved.test(stem),
      'Enter a track name of 1–8 letters, numbers, underscores or hyphens.');
    filename = stem + '.wav';
  } else {
    requireValue(row, 'Choose a matching prompt from the catalogue.');
    const [group, name] = row;
    requireValue(/^[a-z0-9_-]+\.wav$/i.test(name) && !reserved.test(name), 'Invalid catalogue filename.');
    if (kind === 'system' && group === 'SYSTEM') dirs = [...base, 'SYSTEM'];
    else if (kind === 'script' && group === 'INAV') dirs = ['SCRIPTS', 'TELEMETRY', 'iNav', packFolder];
    else if (kind === 'script' && group === 'YAAPU') dirs = ['SOUNDS', 'yaapu0', packFolder];
    else if (kind === 'script' && group === 'BETAFLIGHT') dirs = ['SOUNDS', 'en'];
    else requireValue(kind === 'track' && group === 'TRACK', 'Choose a prompt from this callout category.');
    filename = name;
  }
  return { dirs, filename, modelName, path: [...dirs, filename].join('/') };
}
