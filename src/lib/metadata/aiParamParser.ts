import type { AiParamSummary } from '@/src/types/metadata';

const AI_TEXT_KEYS = new Set([
  'parameters',
  'prompt',
  'workflow',
  'sd-metadata',
  'invokeai_metadata',
  'invokeai_graph',
  'generation_data',
  'dream',
  'comment',
  'description',
  'source',
  'software',
  'usercomment',
]);

export function isAiRelevantKey(key: string): boolean {
  return AI_TEXT_KEYS.has(key.toLowerCase().trim());
}

/**
 * Parses Automatic1111 / Forge / SD.Next / Civitai parameter strings,
 * ComfyUI JSON workflows, InvokeAI JSON, NovelAI tags, or Midjourney prompts.
 */
export function parseAiGenerationText(
  key: string,
  text: string
): AiParamSummary | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const lowerKey = key.toLowerCase().trim();

  // 1. ComfyUI JSON (`prompt` or `workflow`)
  if (
    (lowerKey === 'prompt' || lowerKey === 'workflow' || trimmed.startsWith('{')) &&
    (trimmed.includes('KSampler') ||
      trimmed.includes('CheckpointLoaderSimple') ||
      trimmed.includes('CLIPTextEncode') ||
      trimmed.includes('"class_type"'))
  ) {
    try {
      const json = JSON.parse(trimmed);
      const extra: Record<string, string> = {};
      const prompts: string[] = [];
      let steps: string | undefined;
      let sampler: string | undefined;
      let cfgScale: string | undefined;
      let seed: string | undefined;
      let model: string | undefined;

      const nodes = Array.isArray(json.nodes) ? json.nodes : Object.values(json);
      for (const node of nodes) {
        if (!node || typeof node !== 'object') continue;
        const n = node as Record<string, unknown>;
        const classType = String(n.class_type ?? n.type ?? '');
        const inputs = (n.inputs as Record<string, unknown>) ?? {};

        if (classType.includes('CLIPTextEncode') && typeof inputs.text === 'string') {
          if (inputs.text.trim()) prompts.push(inputs.text.trim());
        }
        if (classType.includes('CheckpointLoader') && typeof inputs.ckpt_name === 'string') {
          model = inputs.ckpt_name;
        }
        if (classType.includes('UNETLoader') && typeof inputs.unet_name === 'string') {
          model = inputs.unet_name;
        }
        if (classType.includes('KSampler')) {
          if (inputs.steps != null) steps = String(inputs.steps);
          if (inputs.sampler_name != null) sampler = String(inputs.sampler_name);
          if (inputs.cfg != null) cfgScale = String(inputs.cfg);
          if (inputs.seed != null) seed = String(inputs.seed);
          if (inputs.noise_seed != null) seed = String(inputs.noise_seed);
        }
      }

      if (lowerKey === 'workflow' && Array.isArray(json.nodes)) {
        extra['Node Count'] = String(json.nodes.length);
      }

      return {
        tool: 'ComfyUI',
        positivePrompt: prompts[0],
        negativePrompt: prompts[1],
        steps,
        sampler,
        cfgScale,
        seed,
        model,
        extra,
        rawText: trimmed,
      };
    } catch {
      // fall through
    }
  }

  // 2. InvokeAI JSON
  if (lowerKey === 'sd-metadata' || lowerKey === 'invokeai_metadata') {
    try {
      const json = JSON.parse(trimmed);
      return {
        tool: 'InvokeAI',
        positivePrompt: json.image?.prompt?.[0]?.prompt ?? json.positive_prompt,
        negativePrompt: json.negative_prompt,
        steps: json.image?.steps != null ? String(json.image.steps) : undefined,
        sampler: json.image?.sampler ?? json.scheduler,
        cfgScale: json.image?.cfg_scale != null ? String(json.image.cfg_scale) : undefined,
        seed: json.image?.seed != null ? String(json.image.seed) : undefined,
        model: json.model_name ?? json.image?.model,
        extra: {},
        rawText: trimmed,
      };
    } catch {
      // fall through
    }
  }

  // 3. Automatic1111 / Forge / Civitai / Fooocus (`parameters` or UserComment)
  if (
    /Steps:\s*\d+/i.test(trimmed) &&
    (/Sampler:/i.test(trimmed) || /CFG scale:/i.test(trimmed) || /Seed:/i.test(trimmed))
  ) {
    const negSplit = trimmed.split(/\nNegative prompt:\s*/i);
    let positivePrompt = negSplit[0]?.trim();
    let rest = negSplit[1] ?? '';
    let negativePrompt: string | undefined;

    if (negSplit.length > 1) {
      const stepsIdx = rest.search(/\nSteps:\s*\d+/i);
      if (stepsIdx !== -1) {
        negativePrompt = rest.slice(0, stepsIdx).trim();
        rest = rest.slice(stepsIdx).trim();
      } else {
        negativePrompt = rest.trim();
        rest = '';
      }
    } else {
      const stepsIdx = trimmed.search(/\nSteps:\s*\d+/i);
      if (stepsIdx !== -1) {
        positivePrompt = trimmed.slice(0, stepsIdx).trim();
        rest = trimmed.slice(stepsIdx).trim();
      }
    }

    const extractKV = (label: string) => {
      const m = rest.match(new RegExp(`${label}:\\s*([^,\\n]+)`, 'i'));
      return m ? m[1].trim() : undefined;
    };

    const extra: Record<string, string> = {};
    const hiresUpscaler = extractKV('Hires upscaler');
    const denoising = extractKV('Denoising strength');
    if (hiresUpscaler) extra['Hires upscaler'] = hiresUpscaler;
    if (denoising) extra['Denoising strength'] = denoising;

    return {
      tool: rest.includes('Forge') ? 'Stable Diffusion Forge' : 'Automatic1111 / Stable Diffusion',
      positivePrompt,
      negativePrompt,
      steps: extractKV('Steps'),
      sampler: extractKV('Sampler'),
      cfgScale: extractKV('CFG scale'),
      seed: extractKV('Seed'),
      model: extractKV('Model'),
      modelHash: extractKV('Model hash'),
      size: extractKV('Size'),
      extra,
      rawText: trimmed,
    };
  }

  // 4. Midjourney parameters (--ar, --v, --stylize, Job ID)
  if (
    /--(?:v|version|ar|stylize|chaos|iw|niji|seed)\s+[0-9.:]+/i.test(trimmed) ||
    /Job ID:\s*[0-9a-f-]{8,}/i.test(trimmed)
  ) {
    const jobMatch = trimmed.match(/Job ID:\s*([0-9a-f-]{8,})/i);
    return {
      tool: 'Midjourney',
      positivePrompt: trimmed.replace(/Job ID:.*$/i, '').trim(),
      extra: jobMatch ? { 'Job ID': jobMatch[1] } : {},
      rawText: trimmed,
    };
  }

  // 5. NovelAI
  if (lowerKey === 'comment' && trimmed.startsWith('{') && /"uc"\s*:|"steps"\s*:/i.test(trimmed)) {
    try {
      const json = JSON.parse(trimmed);
      return {
        tool: 'NovelAI',
        positivePrompt: json.prompt,
        negativePrompt: json.uc,
        steps: json.steps != null ? String(json.steps) : undefined,
        sampler: json.sampler,
        cfgScale: json.scale != null ? String(json.scale) : undefined,
        seed: json.seed != null ? String(json.seed) : undefined,
        extra: {},
        rawText: trimmed,
      };
    } catch {
      // ignore
    }
  }

  return null;
}
