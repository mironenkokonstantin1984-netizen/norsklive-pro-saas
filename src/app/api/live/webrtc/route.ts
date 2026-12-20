import { createLiveWebrtcHandler } from '../../../../server/live/liveWebrtcHandler';

export const runtime = 'nodejs';

const handlePost = createLiveWebrtcHandler();

export async function POST(req: Request): Promise<Response> {
  return handlePost(req);
}
