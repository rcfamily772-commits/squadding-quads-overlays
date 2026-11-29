// The same RIFF/PCM layout as the Squadding Quads Radio Toolbox WAV exporter.
export const sampleRate = 32000;

export function encodeWave(samples) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  function tag(offset, value) {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  }
  tag(0, 'RIFF');
  view.setUint32(4, buffer.byteLength - 8, true);
  tag(8, 'WAVE');
  tag(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  tag(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const value = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, Math.round(value * (value < 0 ? 32768 : 32767)), true);
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

export async function convertClip(file) {
  const decoder = new OfflineAudioContext(1, 1, sampleRate);
  const buffer = await decoder.decodeAudioData(await file.arrayBuffer());
  if (!buffer.length) throw new Error('Empty audio');
  const output = new OfflineAudioContext(1, buffer.length, sampleRate);
  const source = output.createBufferSource();
  source.buffer = buffer;
  source.connect(output.destination);
  source.start();
  const rendered = await output.startRendering();
  const samples = rendered.getChannelData(0);
  const peaks = new Float32Array(160);
  for (let i = 0; i < samples.length; i++) {
    const bin = Math.floor(i * peaks.length / samples.length);
    peaks[bin] = Math.max(peaks[bin], Math.abs(samples[i]));
  }
  return { blob: encodeWave(samples), peaks, channels: buffer.numberOfChannels, duration: rendered.duration };
}
