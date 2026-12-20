import { createLiveSessionHandler } from '../../../../server/live/liveSessionHandler';

export const runtime = 'nodejs';

const handlePost = createLiveSessionHandler();

export async function POST(req: Request): Promise<Response> {
  return handlePost(req);
}
