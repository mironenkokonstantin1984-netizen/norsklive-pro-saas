import { notFound } from 'next/navigation';
import { scenariosByModule } from '../../../content/scenarios';
import {
  getLiveMaxDurationSec,
  getLiveModel,
  isLiveLabEnabled
} from '../../../server/live/config';
import LiveLabClient from './LiveLabClient';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Live Lab · NorskLive' };

export default function LiveLabPage() {
  if (!isLiveLabEnabled()) {
    notFound();
  }

  const scenarios = (scenariosByModule.norskprove || []).map((sc) => ({
    id: sc.id,
    title: sc.title,
    level: sc.level
  }));

  return (
    <LiveLabClient
      scenarios={scenarios}
      liveModel={getLiveModel()}
      maxDurationSec={getLiveMaxDurationSec()}
    />
  );
}
