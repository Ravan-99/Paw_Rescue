import { useState } from 'react';
import {
  Cat,
  Dog,
  Feather,
  Home,
  MapPin,
  Moon,
  Navigation,
  Sparkles,
  Sun,
  User,
} from 'lucide-react';
import {
  BottomSheet,
  CaseCard,
  CaseCardSkeleton,
  Chip,
  ConfidenceBar,
  EmptyState,
  FloatingBottomNav,
  LanguageToggle,
  MapMarker,
  PillButton,
  SeverityChip,
  SlideToAccept,
  StatusTimeline,
} from '../components/ui';
import { colors } from '../design/tokens';
import { useUiStore } from '../stores/uiStore';

export function DesignSystemPage() {
  const { theme, toggleTheme, addToast } = useUiStore();
  const [activeFilter, setActiveFilter] = useState('nearby');
  const [navTab, setNavTab] = useState('home');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [acceptedDemo, setAcceptedDemo] = useState(false);

  return (
    <div className="bg-pastel-canvas min-h-screen py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto space-y-10">
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-4 rounded-[28px] bg-white/85 dark:bg-[#1C1C1C]/90 backdrop-blur-xl p-6 border border-[#E5E5E5] dark:border-[#2E2E2E] shadow-sm">
          <div>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FFD60A] text-[#0F0F0F] text-xs font-bold mb-2">
              <Sparkles size={13} strokeWidth={2} aria-hidden="true" />
              PawRescue Design System v2.0
            </span>
            <h1 className="heading-display text-3xl sm:text-4xl text-[#0F0F0F] dark:text-white">
              Tokens &amp; Signature Components
            </h1>
            <p className="text-sm text-[#5C5C5C] dark:text-[#A3A3A3] mt-1">
              Unified yellow (#FFD60A) &amp; ink black (#0F0F0F) mobile-first UI kit.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <LanguageToggle />
            <PillButton
              variant="white"
              size="sm"
              onClick={toggleTheme}
              aria-label="Toggle light and dark mode"
            >
              {theme === 'dark' ? (
                <>
                  <Sun size={16} strokeWidth={2} />
                  Light
                </>
              ) : (
                <>
                  <Moon size={16} strokeWidth={2} />
                  Dark
                </>
              )}
            </PillButton>
          </div>
        </header>

        {/* Color Palette */}
        <section className="rounded-[28px] bg-white dark:bg-[#1C1C1C] p-6 border border-[#E5E5E5] dark:border-[#2E2E2E] space-y-4">
          <h2 className="heading-display text-xl text-[#0F0F0F] dark:text-white">
            1. Color Tokens &amp; Contrast Rules
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { name: 'Primary Yellow', hex: colors.brand.yellow, text: '#0F0F0F' },
              { name: 'Ink Black', hex: colors.brand.ink, text: '#FFFFFF' },
              { name: 'Critical Red', hex: colors.severity.critical, text: '#FFFFFF' },
              { name: 'High Orange', hex: colors.severity.high, text: '#FFFFFF' },
              { name: 'Moderate Amber', hex: colors.severity.moderate, text: '#0F0F0F' },
              { name: 'Low Green', hex: colors.severity.low, text: '#FFFFFF' },
              { name: 'Rescued Teal', hex: colors.status.rescued, text: '#FFFFFF' },
              { name: 'Neutral Tile', hex: colors.neutral.tile, text: '#0F0F0F' },
            ].map((swatch) => (
              <div
                key={swatch.name}
                className="rounded-2xl p-4 border border-[#E5E5E5] dark:border-[#2E2E2E]"
                style={{ backgroundColor: swatch.hex, color: swatch.text }}
              >
                <p className="text-xs font-bold">{swatch.name}</p>
                <p className="text-xs opacity-85 font-mono mt-1">{swatch.hex}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Buttons & Chips */}
        <section className="rounded-[28px] bg-white dark:bg-[#1C1C1C] p-6 border border-[#E5E5E5] dark:border-[#2E2E2E] space-y-5">
          <h2 className="heading-display text-xl text-[#0F0F0F] dark:text-white">
            2. PillButton, Chips &amp; SeverityChip
          </h2>
          <div className="flex flex-wrap gap-3">
            <PillButton
              variant="yellow"
              onClick={() =>
                addToast({
                  title: 'Report queued',
                  description: 'Dhanmondi 27 · Critical case',
                  variant: 'warning',
                })
              }
            >
              Report an animal (Yellow)
            </PillButton>
            <PillButton variant="black" onClick={() => setSheetOpen(true)}>
              Open BottomSheet (Black)
            </PillButton>
            <PillButton
              variant="white"
              onClick={() =>
                addToast({
                  title: 'Rescue completed',
                  description: 'Status updated to Rescued',
                  variant: 'success',
                })
              }
            >
              Trigger Success Toast (White)
            </PillButton>
          </div>

          <div className="flex flex-wrap gap-2">
            {[
              { id: 'nearby', label: 'Nearby', icon: <MapPin size={15} /> },
              { id: 'dogs', label: 'Dogs', icon: <Dog size={15} /> },
              { id: 'cats', label: 'Cats', icon: <Cat size={15} /> },
              { id: 'birds', label: 'Birds', icon: <Feather size={15} /> },
            ].map((chip) => (
              <Chip
                key={chip.id}
                active={activeFilter === chip.id}
                icon={chip.icon}
                onClick={() => setActiveFilter(chip.id)}
              >
                {chip.label}
              </Chip>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            <SeverityChip severity="critical" />
            <SeverityChip severity="high" />
            <SeverityChip severity="moderate" />
            <SeverityChip severity="low" />
          </div>
        </section>

        {/* CaseCard & SlideToAccept */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
          <div className="space-y-3">
            <h2 className="heading-display text-xl text-[#0F0F0F] dark:text-white">
              3. CaseCard &amp; SlideToAccept
            </h2>
            <CaseCard
              title="Injured dog, hind leg"
              location="Dhanmondi 27 · area ~400 m"
              timeAgo="14 min ago"
              severity="critical"
              distanceLabel="0.8 km"
              etaLabel="8 min"
              imageUrl="/images/street-dog-dhaka.jpg"
              imageAlt="Injured street dog near Dhanmondi 27"
              accepted={acceptedDemo}
              onAccept={() => {
                setAcceptedDemo(true);
                addToast({
                  title: 'Case accepted',
                  description: 'Exact coordinates unlocked for Dhanmondi 27.',
                  variant: 'success',
                });
              }}
              onOpen={() => setSheetOpen(true)}
            />
            <div className="pt-2">
              <SlideToAccept
                label="Standalone SlideToAccept"
                onAccept={() => {
                  addToast({ title: 'Accepted via SlideToAccept', variant: 'success' });
                }}
              />
            </div>
          </div>

          <div className="space-y-4">
            <h2 className="heading-display text-xl text-[#0F0F0F] dark:text-white">
              4. ConfidenceBar, StatusTimeline &amp; Markers
            </h2>
            <ConfidenceBar
              label="Dog · Injured hind leg"
              value={0.87}
              helperText="Advisory only — verified volunteers confirm or override."
            />
            <div className="rounded-[28px] bg-white dark:bg-[#1C1C1C] p-5 border border-[#E5E5E5] dark:border-[#2E2E2E]">
              <StatusTimeline currentStatus="In Progress" />
            </div>
            <div className="rounded-[28px] bg-[#0F0F0F] p-5 flex items-center justify-between">
              <span className="text-xs font-semibold text-neutral-300">
                Pulsing MapMarkers (Dark Map Surface)
              </span>
              <div className="flex items-center gap-2">
                <MapMarker severity="critical" selected />
                <MapMarker severity="high" />
                <MapMarker severity="moderate" />
                <MapMarker severity="low" />
              </div>
            </div>
          </div>
        </section>

        {/* BottomNav, Skeleton & EmptyState */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
          <div className="space-y-4">
            <h2 className="heading-display text-xl text-[#0F0F0F] dark:text-white">
              5. FloatingBottomNav &amp; Skeleton
            </h2>
            <div className="flex justify-center py-4 rounded-[28px] bg-white/60 dark:bg-[#1C1C1C]/60 border border-[#E5E5E5] dark:border-[#2E2E2E]">
              <FloatingBottomNav
                items={[
                  {
                    id: 'home',
                    label: 'Home',
                    icon: <Home size={20} strokeWidth={2} />,
                    active: navTab === 'home',
                    onClick: () => setNavTab('home'),
                  },
                  {
                    id: 'map',
                    label: 'Map',
                    icon: <Navigation size={20} strokeWidth={2} />,
                    active: navTab === 'map',
                    onClick: () => setNavTab('map'),
                  },
                  {
                    id: 'profile',
                    label: 'Profile',
                    icon: <User size={20} strokeWidth={2} />,
                    active: navTab === 'profile',
                    onClick: () => setNavTab('profile'),
                  },
                ]}
              />
            </div>
            <CaseCardSkeleton />
          </div>

          <div className="space-y-4">
            <h2 className="heading-display text-xl text-[#0F0F0F] dark:text-white">
              6. EmptyState
            </h2>
            <EmptyState
              title="No nearby cases right now"
              description="All reported animals within 10 km have been picked up by verified volunteers."
              action={<PillButton variant="yellow">Expand search radius</PillButton>}
            />
          </div>
        </section>
      </div>

      <BottomSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Dhanmondi 27 · Critical Case"
      >
        <div className="space-y-4">
          <SeverityChip severity="critical" />
          <p className="text-sm text-[#5C5C5C] dark:text-[#A3A3A3]">
            Exact location unlocks only for verified volunteers. AI triage is advisory only.
          </p>
          <StatusTimeline currentStatus="Accepted" orientation="horizontal" />
          <PillButton variant="black" fullWidth onClick={() => setSheetOpen(false)}>
            Start rescue
          </PillButton>
        </div>
      </BottomSheet>
    </div>
  );
}
