import type { APIRoute } from 'astro';
import { lawsMarkdown } from '../../data/laws';

/** The twenty laws as one file to give Claude: a Claude Code skill, or a file for a project. */
export const GET: APIRoute = () =>
  new Response(lawsMarkdown(), { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
