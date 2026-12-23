import type { APIRoute } from "astro";
import { readBrief } from "../../../postbox/brief.mjs";

export const GET: APIRoute = ({ request, params }) => readBrief(request, params.id);
