import { createSessionsFinishHandler } from '../../../../server/sessionsFinishHandler';

export const runtime = 'nodejs';

const handlePost = createSessionsFinishHandler();

export async function POST(req: Request): Promise<Response> {
  return handlePost(req);
}
