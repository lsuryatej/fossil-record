export interface Tier {
  name: 'high' | 'medium' | 'low';
  maxAgents: number;
  dprCap: number;
  heightRes: number;
  meshSeg: number;
  msaa: number;
  atmSteps: number;
  /** Upper bound on internal render pixels. */
  pixelBudget: number;
  reason: string;
}

const TIERS: Record<Tier['name'], Omit<Tier, 'reason'>> = {
  high: { name: 'high', maxAgents: 5000, dprCap: 2, heightRes: 512, meshSeg: 256, msaa: 4, atmSteps: 8, pixelBudget: 2.2e6 },
  medium: { name: 'medium', maxAgents: 3000, dprCap: 1.5, heightRes: 256, meshSeg: 160, msaa: 2, atmSteps: 6, pixelBudget: 1.6e6 },
  low: { name: 'low', maxAgents: 1200, dprCap: 1, heightRes: 128, meshSeg: 96, msaa: 0, atmSteps: 5, pixelBudget: 0.9e6 },
};

/** Pick a quality tier from what the browser reveals about the GPU and device. `?tier=` overrides. */
export function detectTier(gl: WebGL2RenderingContext): Tier {
  const forced = new URLSearchParams(location.search).get('tier');
  if (forced === 'high' || forced === 'medium' || forced === 'low') return { ...TIERS[forced], reason: 'forced by URL' };

  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  const nav = navigator as Navigator & { deviceMemory?: number };
  const mobile =
    /Android|iPhone|iPad|iPod|Mobile/i.test(nav.userAgent) ||
    (nav.maxTouchPoints > 1 && Math.min(screen.width, screen.height) < 900);
  const cores = nav.hardwareConcurrency || 4;
  const mem = nav.deviceMemory ?? 8;
  const hdr = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));

  if (/SwiftShader|llvmpipe|Software|Basic Render/i.test(gpu)) return { ...TIERS.low, reason: `software renderer (${gpu})` };
  if (!hdr) return { ...TIERS.low, reason: 'no float render targets' };
  if (/Mali-[4T]|Mali-G[357]\d\b|Adreno \(TM\) [2-5]\d\d|PowerVR|HD Graphics [2-6]\d{3}|HD Graphics\b(?! \d)/i.test(gpu))
    return { ...TIERS.low, reason: `weak GPU (${gpu})` };
  if (mobile) {
    if (mem <= 4 || cores <= 4) return { ...TIERS.low, reason: 'mobile device with little memory' };
    return { ...TIERS.medium, reason: 'mobile device' };
  }
  if (/Intel/i.test(gpu) && !/Arc/i.test(gpu)) return { ...TIERS.medium, reason: `integrated GPU (${gpu})` };
  if (mem <= 4 || cores <= 4) return { ...TIERS.medium, reason: 'few cores or little memory' };
  return { ...TIERS.high, reason: gpu };
}
