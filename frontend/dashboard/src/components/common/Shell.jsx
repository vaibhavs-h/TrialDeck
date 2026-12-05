import { useEffect, useState } from 'react';
import { invoke } from '@forge/bridge';

const subNav = [
  { label: 'Overview', href: '#/' },
  { label: 'Deviations', href: '#/coordinator' },
  { label: 'CAPA Tracker', href: '#/capa' },
  { label: 'Site Directory', href: '#/sites' },
  { label: 'Reports', href: '#/reports' },
  { label: 'Amendments', href: '#/amendment' },
  { label: 'Settings', href: '#/settings' },
];
const sideNav = [
  { icon: 'dashboard', label: 'Operational Summary', href: '#/' },
  { icon: 'warning', label: 'Protocol Deviations', href: '#/coordinator' },
  { icon: 'assignment_turned_in', label: 'CAPA Register', href: '#/capa' },
  { icon: 'local_hospital', label: 'Trial Sites', href: '#/sites' },
  { icon: 'query_stats', label: 'Safety & Compliance', href: '#/reports' },
  { icon: 'description', label: 'Protocol Amendments', href: '#/amendment' },
  { icon: 'settings', label: 'Hub Settings', href: '#/settings' },
];

const SETUP_URL = 'https://github.com/vaibhavs-h/TrialDeck/blob/main/SETUP.md';

const Icon = ({ name, className = '' }) => (
  <span className={`material-symbols-outlined ${className}`}>{name}</span>
);

const iconBtn =
  'p-space-xs text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface rounded transition-colors flex items-center justify-center cursor-pointer';

export default function Shell({ children, activeSub = 'Overview', activeSide = 'Operational Summary' }) {
  const [scope, setScope] = useState(null);
  const [scopeModalOpen, setScopeModalOpen] = useState(false);
  const [savingScope, setSavingScope] = useState(false);

  const loadScope = () => {
    invoke('getProjectScope')
      .then(res => setScope(res))
      .catch(() => {});
  };

  useEffect(() => {
    loadScope();
  }, []);

  const handleSelectScope = async (scopeKey) => {
    setSavingScope(true);
    try {
      const updated = await invoke('setProjectScope', { scopeKey });
      setScope(updated);
      setScopeModalOpen(false);
      window.location.reload();
    } catch {
      setSavingScope(false);
    }
  };

  const scopeLabel = scope?.isAllProjects
    ? (scope.detectedProjects?.length ? `All Projects (${scope.detectedProjects.length})` : 'All Projects')
    : (scope?.selectedProject ? `${scope.selectedProject.name} (${scope.selectedProject.key})` : 'All Projects');
  return (
    <>
      <div className="fixed top-0 left-0 right-0 z-50 flex flex-col bg-surface-container-lowest border-b border-outline-variant">
        {/* Jira top bar */}
        <header className="h-14 w-full px-margin flex items-center justify-between border-b border-outline-variant bg-surface-container-lowest">
          <div className="flex items-center gap-space-md">
            <div className="flex items-center gap-space-sm">
              <div className="w-6 h-6 rounded bg-primary-container flex items-center justify-center">
                <Icon name="developer_board" className="text-on-primary text-[16px]" />
              </div>
              <span className="font-headline-sm text-headline-sm text-on-surface">Jira</span>
            </div>
            <span className="text-outline-variant">/</span>
            <div className="flex items-center gap-space-xs">
              <span className="font-headline-sm text-headline-sm text-on-surface font-semibold">TrialDeck</span>
              <span className="text-on-surface-variant font-body-md text-body-md hidden sm:inline">/ {scopeLabel}</span>
            </div>
          </div>
          <div className="flex items-center gap-space-sm">
            <a
              href={SETUP_URL}
              target="_blank"
              rel="noreferrer"
              aria-label="Setup guide"
              title="Open SETUP.md guide"
              className={iconBtn}
            >
              <Icon name="help" className="text-[20px]" />
            </a>
            <a
              href="#/settings"
              aria-label="Settings"
              title="Hub Settings"
              className={iconBtn}
            >
              <Icon name="settings" className="text-[20px]" />
            </a>
          </div>
        </header>

        {/* TrialDeck sub bar */}
        <div className="h-12 w-full px-margin bg-surface-container-lowest flex items-center justify-between">
          <div className="flex items-center gap-space-md">
            <div className="flex items-center gap-space-xs mr-space-md">
              <Icon name="biotech" className="text-primary text-[18px]" />
              <span className="font-label-md text-label-md uppercase tracking-wider text-on-surface">TrialDeck</span>
            </div>
            <nav className="flex items-center gap-space-md h-12 overflow-x-auto">
              {subNav.map(({ label, href }) => {
                const active = label === activeSub;
                return (
                  <a
                    key={label}
                    href={href}
                    aria-current={active ? 'page' : undefined}
                    className={`h-12 flex items-center whitespace-nowrap transition-colors font-headline-sm text-headline-sm ${
                      active
                        ? 'text-primary border-b-2 border-primary font-bold'
                        : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    {label}
                  </a>
                );
              })}
            </nav>
          </div>
          <span className="font-label-sm text-label-sm uppercase px-2 py-0.5 bg-surface-container-low text-tertiary rounded border border-outline-variant">
            Live Jira Workspace
          </span>
        </div>
      </div>

      {/* Sidebar */}
      <aside className="fixed left-0 top-[6.5rem] h-[calc(100vh-6.5rem)] w-64 bg-surface-container-lowest border-r border-outline-variant z-40 flex flex-col p-space-md overflow-y-auto">
        <div className="px-space-sm mb-space-md">
          <span className="font-label-sm text-label-sm uppercase tracking-wider text-outline">Operations Scope</span>
        </div>
        <nav className="flex flex-col gap-space-xs">
          {sideNav.map((item) => ({ ...item, active: item.label === activeSide })).map(({ icon, label, href, active }) => (
            <a
              key={label}
              href={href}
              aria-current={active ? 'page' : undefined}
              className={`flex items-center gap-space-sm px-space-sm py-2 rounded transition-colors ${
                active
                  ? 'bg-secondary-container text-on-surface font-bold'
                  : 'text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface font-body-md text-body-md'
              }`}
            >
              <Icon name={icon} className="text-[18px]" />
              {label}
            </a>
          ))}
        </nav>
        <button
          type="button"
          onClick={() => setScopeModalOpen(true)}
          title="Change active project scope"
          className="mt-auto pt-space-md border-t border-outline-variant px-space-sm flex items-center justify-between text-outline hover:text-on-surface w-full text-left cursor-pointer"
        >
          <span className="font-code text-code text-[11px] truncate max-w-[170px]" title={scopeLabel}>
            {scopeLabel}
          </span>
          <Icon name="clinical_notes" className="text-[16px] text-primary" />
        </button>
      </aside>

      {scopeModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#091E42]/50 p-4">
          <div className="bg-white rounded-lg shadow-xl max-w-md w-full p-5 border border-[#DFE1E6]">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-headline-md text-[#172B4D] font-bold">Select Project Scope</h2>
              <button type="button" onClick={() => setScopeModalOpen(false)} className="text-[#6B778C] hover:text-[#172B4D]">
                <Icon name="close" className="text-[20px]" />
              </button>
            </div>
            <p className="font-body-md text-[13px] text-[#6B778C] mb-4">
              Choose which Jira project&apos;s Protocol Deviations to display across TrialDeck.
            </p>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                disabled={savingScope}
                onClick={() => handleSelectScope('ALL')}
                className={`px-3 py-2 rounded border text-left text-[13px] font-medium ${
                  scope?.isAllProjects ? 'border-[#0052CC] bg-[#DEEBFF] text-[#0747A6]' : 'border-[#DFE1E6] hover:bg-[#F4F5F7]'
                }`}
              >
                All Projects ({scope?.detectedProjects?.length || 0} detected)
              </button>
              {(scope?.detectedProjects || []).map(p => (
                <button
                  key={p.key}
                  type="button"
                  disabled={savingScope}
                  onClick={() => handleSelectScope(p.key)}
                  className={`px-3 py-2 rounded border text-left text-[13px] font-medium ${
                    !scope?.isAllProjects && scope?.selectedScope === p.key
                      ? 'border-[#0052CC] bg-[#DEEBFF] text-[#0747A6]'
                      : 'border-[#DFE1E6] hover:bg-[#F4F5F7]'
                  }`}
                >
                  {p.name} ({p.key})
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="pl-64">
        <main className="relative pt-[6.5rem] min-h-screen bg-surface w-full px-margin">{children}</main>
      </div>
    </>
  );
}
