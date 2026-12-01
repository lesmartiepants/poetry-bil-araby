import { afterEach, describe, expect, it } from 'vitest';
import {
  estimateLocalMemoryMB,
  estimateTokens,
  localTimeoutMs,
  planAlignment,
} from '../../server/word-alignment-budget.js';

const lines = ['سَلَامٌ عَلَيْكُمْ', 'صَبْرٌ جَمِيلٌ'];
afterEach(() => {
  for (const k of [
    'ALIGN_MEMORY_BUDGET_MB',
    'ALIGN_GEMINI_MAX_SECONDS',
    'RECITATION_ALIGNER_LOCAL_TIMEOUT_MS',
  ])
    delete process.env[k];
});

describe('alignment budget (no fixed duration cap)', () => {
  it('by default (512 MB Starter) aligns up to ~5 minutes locally and sends longer takes to Gemini', () => {
    expect(planAlignment({ seconds: 60, bytes: 5e5, tokens: 400 }).engine).toBe('local');
    expect(planAlignment({ seconds: 240, bytes: 2e6, tokens: 1560 }).engine).toBe('local');
    expect(planAlignment({ seconds: 360, bytes: 3e6, tokens: 2340 }).engine).toBe('gemini');
    expect(planAlignment({ seconds: 597, bytes: 5e6, tokens: 3900 }).engine).toBe('gemini');
  });
  it('runs a 10-minute poem locally when the budget is raised (Render Standard)', () => {
    process.env.ALIGN_MEMORY_BUDGET_MB = '150';
    const plan = planAlignment({ seconds: 597, bytes: 5e6, tokens: 3900 });
    expect(plan.engine).toBe('local');
    expect(estimateLocalMemoryMB({ seconds: 597, tokens: 3900 })).toBeLessThan(60);
  });
  it('sends a take over the memory budget to Gemini, and one past Gemini limits to nobody', () => {
    process.env.ALIGN_MEMORY_BUDGET_MB = '20';
    expect(planAlignment({ seconds: 597, bytes: 5e6, tokens: 3900 }).engine).toBe('gemini');
    expect(planAlignment({ seconds: 2400, bytes: 5e6, tokens: 3900 }).engine).toBe('none');
    expect(planAlignment({ seconds: 597, bytes: 80e6, tokens: 3900 }).engine).toBe('none');
  });
  it('uses Gemini when the model is missing, and the scaled timeout grows with length', () => {
    expect(planAlignment({ seconds: 30, lines, localReady: false }).engine).toBe('gemini');
    expect(localTimeoutMs(600)).toBeGreaterThan(localTimeoutMs(30));
    process.env.RECITATION_ALIGNER_LOCAL_TIMEOUT_MS = '5000';
    expect(localTimeoutMs(600)).toBe(5000);
  });
  it('estimates tokens from letters', () => {
    expect(estimateTokens(lines)).toBeGreaterThan(10);
  });
});
