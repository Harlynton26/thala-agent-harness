import { performance } from 'node:perf_hooks';
import type { Metric, Measurements } from './types.js';
function available(value: number | undefined, unit: string, scope: string, reason = 'Metric unavailable from this runtime'): Metric {
  return { value: value !== undefined && Number.isFinite(value) ? value : null, unit, scope, unavailableReason: value !== undefined && Number.isFinite(value) ? null : reason };
}
function memory() { try { return process.memoryUsage(); } catch { return undefined; } }
/** Each production trial calls this in its own fresh Node process, not a shared UI/core process. */
export function startMeasurement(): () => Measurements {
  const before = memory();
  let cpu: NodeJS.CpuUsage | undefined;
  try { cpu = process.cpuUsage(); } catch { /* Report unavailable. */ }
  let sampledRss = before?.rss;
  const sample = () => { const current = memory()?.rss; if (current !== undefined) sampledRss = Math.max(sampledRss ?? current, current); };
  const timer = setInterval(sample, 10);
  const began = performance.now();
  return () => {
    clearInterval(timer); sample();
    const after = memory();
    let used: NodeJS.CpuUsage | undefined;
    let maxRss: number | undefined;
    try { if (cpu) used = process.cpuUsage(cpu); } catch { /* Report unavailable. */ }
    try { const value = process.resourceUsage().maxRSS; if (value > 0) maxRss = value; } catch { /* Report unavailable. */ }
    return {
      elapsedMs: available(performance.now() - began, 'ms', 'Fixture construction, engine execution and late-response observation; excludes process startup'),
      cpuUserUs: available(used?.user, 'microseconds', 'Worker process CPU delta, including measurement overhead'),
      cpuSystemUs: available(used?.system, 'microseconds', 'Worker process CPU delta, including measurement overhead'),
      rssBeforeBytes: available(before?.rss, 'bytes', 'Worker process resident memory before fixture'),
      rssAfterBytes: available(after?.rss, 'bytes', 'Worker process resident memory after fixture'),
      rssSampledPeakBytes: available(sampledRss, 'bytes', '10ms samples plus endpoints; can miss brief or synchronous peaks'),
      heapUsedBeforeBytes: available(before?.heapUsed, 'bytes', 'Worker V8 heap before fixture'),
      heapUsedAfterBytes: available(after?.heapUsed, 'bytes', 'Worker V8 heap after fixture; GC is uncontrolled'),
      processLifetimePeakRssKiB: available(maxRss, 'KiB', 'OS high-water mark for entire worker lifetime, including startup'),
      modelTokens: available(undefined, 'tokens', 'Not instrumented', 'No model or token meter in these offline fixtures'),
      gpuMemoryBytes: available(undefined, 'bytes', 'Not instrumented', 'No GPU instrumentation'),
      energyJoules: available(undefined, 'joules', 'Not instrumented', 'No energy instrumentation'),
      networkBytes: available(undefined, 'bytes', 'Not instrumented', 'No network meter; fixtures make no network requests'),
    };
  };
}
