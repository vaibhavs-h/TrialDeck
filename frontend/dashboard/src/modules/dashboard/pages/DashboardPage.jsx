import { useState } from 'react';
import { useDashboard } from '../../../hooks/useDashboard.js';
import { useSettings } from '../../../hooks/useDeviations.js';
import DashboardHeader from '../components/DashboardHeader.jsx';
import KpiRow from '../components/KpiRow.jsx';
import InsightBanner from '../components/InsightBanner.jsx';
import DeviationsBySiteChart from '../components/DeviationsBySiteChart.jsx';
import TrendChart from '../components/TrendChart.jsx';
import OverdueCapaTable from '../components/OverdueCapaTable.jsx';

export default function DashboardPage() {
  const [selectedSite, setSelectedSite] = useState(null);
  const [selectedRange, setSelectedRange] = useState('90');
  const { data, loading, error, refetch } = useDashboard({ site: selectedSite, days: selectedRange });
  const { settings } = useSettings();
  const [hideSampleData, setHideSampleData] = useState(false);

  if (loading) {
    return (
      <div className="p-12 text-center text-[#6B778C] flex flex-col items-center justify-center gap-3">
        <span className="material-symbols-outlined text-[32px] animate-spin text-[#0052CC]">progress_activity</span>
        <span className="font-body-md text-body-md">Loading live Jira operational dashboard...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-8 my-4 rounded border border-[#FFBDAD] bg-[#FFEBE6] text-[#DE350B] flex flex-col items-center gap-3">
        <span className="material-symbols-outlined text-[32px]">error</span>
        <span className="font-headline-sm text-headline-sm font-semibold">Error loading live Jira dashboard</span>
        <span className="font-body-md text-body-md">{error}</span>
        <button
          type="button"
          onClick={() => refetch()}
          className="mt-2 px-4 py-2 bg-[#DE350B] text-white rounded font-body-bold text-body-bold hover:bg-[#BF2600]"
        >
          Retry
        </button>
      </div>
    );
  }

  // Normalize missing work type as an empty dashboard (all counts 0, empty charts/tables)
  const effectiveData = data?.workTypeMissing
    ? {
        ...data,
        isSampleData: false,
        kpis: { total: 0, open: 0, major: 0, overdueCapas: 0, openTrend: '0%', majorShare: '0%' },
        bySite: [],
        trend: [],
        overdueCapasList: [],
        insight: null,
        sites: [],
      }
    : data;

  if (!effectiveData || (effectiveData.isSampleData && hideSampleData)) {
    return (
      <div className="p-12 text-center text-[#6B778C]">
        <p className="font-headline-sm text-headline-sm font-semibold">No protocol deviations found</p>
        <p className="font-body-md text-body-md mt-1">Create a Protocol Deviation issue in your Jira space to populate this view.</p>
        {hideSampleData && (
          <button
            type="button"
            onClick={() => setHideSampleData(false)}
            className="mt-4 px-4 py-2 bg-[#0052CC] text-white rounded text-sm font-medium"
          >
            Show Sample Data Mode
          </button>
        )}
      </div>
    );
  }

  const filteredBySite = selectedSite
    ? effectiveData.bySite.filter(s => s.name === selectedSite || s.id === selectedSite)
    : effectiveData.bySite;

  const filteredOverdue = selectedSite
    ? (effectiveData.overdueCapasList || []).filter(item => item.site === selectedSite)
    : (effectiveData.overdueCapasList || []);

  return (
    <div className="flex flex-col w-full pb-12">
      {effectiveData.isSampleData && (
        <div className="mb-4 p-4 rounded-md bg-[#DEEBFF] border border-[#B3D4FF] text-[#0747A6] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-sm">
          <div className="flex items-center gap-2.5">
            <span className="material-symbols-outlined text-[24px] text-[#0052CC]">biotech</span>
            <div>
              <span className="font-headline-sm font-bold block">Sample Data Mode Active</span>
              <span className="font-body-md text-[13px] text-[#172B4D]">
                Showing 12 realistic synthetic clinical protocol deviations across 6 sites. Create real tickets in Jira to see your live data automatically.
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setHideSampleData(true)}
            className="px-3 py-1.5 bg-white hover:bg-[#F4F5F7] border border-[#B3D4FF] rounded text-[12px] font-semibold text-[#0052CC] shrink-0"
          >
            Hide Sample Data
          </button>
        </div>
      )}

      <DashboardHeader
        sites={effectiveData.sites || []}
        selectedSite={selectedSite}
        onSiteChange={setSelectedSite}
        selectedRange={selectedRange}
        onRangeChange={setSelectedRange}
        exportData={filteredOverdue}
      />
      {effectiveData.emptyFilterMessage ? (
        <div className="p-8 my-4 rounded border border-[#DFE1E6] bg-[#FAFBFC] text-center text-[#6B778C]">
          <p className="font-headline-sm text-headline-sm font-semibold text-[#172B4D]">{effectiveData.emptyFilterMessage}</p>
          <p className="font-body-md text-body-md mt-1">Try widening the date range or selecting All Sites.</p>
        </div>
      ) : (
        <>
          <KpiRow
            data={{
              ...effectiveData.kpis,
              simulatedThreshold: settings?.targetThreshold ? `≤ ${settings.targetThreshold}` : effectiveData.kpis.simulatedThreshold
            }}
          />
          {effectiveData.insight && <InsightBanner insight={effectiveData.insight} />}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mt-4">
            <DeviationsBySiteChart data={filteredBySite} />
            <TrendChart data={effectiveData.trend} />
          </div>
          <OverdueCapaTable data={filteredOverdue} totalOpen={effectiveData.kpis.open} />
        </>
      )}
    </div>
  );
}
