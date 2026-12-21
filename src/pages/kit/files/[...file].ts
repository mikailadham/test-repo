import fs from 'node:fs';
import type { APIRoute, GetStaticPaths } from 'astro';
import { kitTextFiles } from '../../../data/kit';

/**
 * Every source file a prompt-builder kit can hold, served as plain text at
 * `/kit/files/<repo path>.txt` so the builder can pack a zip in the browser. The `.txt` keeps a
 * host from serving `.ts` or `.astro` as something it isn't.
 */
export const getStaticPaths: GetStaticPaths = () =>
  kitTextFiles().map((p) => ({ params: { file: `${p}.txt` }, props: { path: p } }));

export const GET: APIRoute = ({ props }) =>
  new Response(fs.readFileSync(props.path as string, 'utf8'), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
