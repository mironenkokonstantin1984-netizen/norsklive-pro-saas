import { createCurrentSessionHandler } from '../../../../server/sessionsCurrentHandler';

export const runtime = 'nodejs';

const handleGet = createCurrentSessionHandler();

export async function GET(req: Request): Promise<Response> {
  return handleGet(req);
}
