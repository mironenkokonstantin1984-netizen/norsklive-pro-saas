import {
  createProfileGetHandler,
  createProfilePatchHandler
} from '../../../server/profileHandler';

export const runtime = 'nodejs';

const handleGet = createProfileGetHandler();
const handlePatch = createProfilePatchHandler();

export async function GET(req: Request): Promise<Response> {
  return handleGet(req);
}

export async function PATCH(req: Request): Promise<Response> {
  return handlePatch(req);
}
