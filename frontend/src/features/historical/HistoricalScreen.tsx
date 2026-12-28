import type { Workspace } from '../../app/useWorkspace';
import { PageHeader } from '../../components/common';
import { YearSummary } from './YearSummary';

export function HistoricalScreen({ workspace }: { workspace: Pick<Workspace, 'years'> }) {
  return <><PageHeader title="Historical data" subtitle="Annual summary files are read-only here and remain editable as CSV files." />{workspace.years.filter(year => year.state === 'summarized').map(year => <YearSummary key={year.year} year={year.year} />)}</>;
}
