import type { ClassicSummary } from '@shared/classic/net';
import { DailyScreen } from '../puzzle/DailyScreen';
import { SchoolScreen } from '../school/SchoolScreen';
import { AnalysisScreen, BoardScreen, ReportScreen } from './Analysis';
import { BotScreen } from './BotScreen';
import { LiveScreen } from './LiveScreen';
import { ClassicLobby } from './Lobby';
import type { Place } from './paths';

/** Everything of Klasik behind its door. Loaded only when somebody goes there. */
export function Klasik({ place, games }: { place: Place; games: ClassicSummary[] }) {
  switch (place.at) {
    case 'lobby': return <ClassicLobby games={games} />;
    case 'live': return <LiveScreen code={place.code} />;
    case 'bot': return <BotScreen />;
    case 'review': return <AnalysisScreen id={place.id} />;
    case 'board': return <BoardScreen />;
    case 'report': return <ReportScreen />;
    case 'school': return <SchoolScreen what={place.what} />;
    case 'daily': return <DailyScreen day={place.day} />;
  }
}
