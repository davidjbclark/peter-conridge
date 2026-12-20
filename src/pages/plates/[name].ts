import type { APIRoute } from 'astro'
import { sampleFiles } from '../../book'

export function getStaticPaths() {
  return Array.from(sampleFiles.keys(), (name) => ({ params: { name } }))
}

export const GET: APIRoute = ({ params }) =>
  new Response(sampleFiles.get(params.name), { headers: { 'Content-Type': 'image/webp' } })
