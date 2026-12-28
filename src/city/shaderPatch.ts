import { ShaderStore } from '@babylonjs/core';
import { shadowsFragmentFunctions } from '@babylonjs/core/Shaders/ShadersInclude/shadowsFragmentFunctions';

/**
 * ANGLE's OpenGL ES backend rejects function parameters that are arrays longer than 32 ("sampler count is above
 * the per-stage limit"). Babylon's soft-shadow (PCSS) helpers have one, and they are compiled into every shadow
 * receiver even when unused. Read the constant array directly instead of passing it.
 */
export function patchShadowShader() {
  const key = shadowsFragmentFunctions.name, store = ShaderStore.IncludesShadersStore;
  store[key] = store[key]
    .replace(/vec3\s*\[64\]\s*poissonSamplers/g, 'int sampleSet')
    .replace(/\bpoissonSamplers\[/g, 'PoissonSamplers64[')
    .replace(/\bPoissonSamplers(32|64)\b(?!\s*\[)/g, '0');
}
