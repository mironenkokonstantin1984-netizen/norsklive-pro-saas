import { PathHome } from '../components/path/PathHome';
import { getVisibleWords } from '../lib/words/catalog';
import { getSessionUser, isAuthEnabled } from '../server/auth';
import { checkAiQuota } from '../server/quota';

export const metadata = { title: 'Сегодня · NorskLive' };

// Home route renders PathHome; practice studio is rendered by StudioPage at /studio.
export default async function HomePage() {
  const authEnabled = isAuthEnabled();
  const user = authEnabled ? await getSessionUser() : null;
  const quota = authEnabled && user ? await checkAiQuota(user.id) : null;
  const visibleIds = getVisibleWords().map((w) => w.id);
  return (
    <PathHome
      authEnabled={authEnabled}
      userEmail={user?.email ?? null}
      visibleWordIds={visibleIds}
      limitReached={quota ? !quota.allowed : false}
    />
  );
}

