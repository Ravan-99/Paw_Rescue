import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  Camera,
  Check,
  MapPin,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  CountUpNumber,
  FloatingCard,
  ScrollReveal,
} from '../components/motion/MotionPrimitives';
import { SPRING_SNAPPY } from '../components/motion/motionPresets';
import {
  MapMarker,
  PillButton,
  SeverityChip,
} from '../components/ui';
import type { SeverityLevel } from '../design/tokens';
import { DEMO_MOCK_CASES, DEMO_MOCK_STATS } from '../data/mockCases';
import { fetchPublicReports, type PublicReportSummary } from '../lib/api';

function getSeverityLevel(value: number | null | undefined): SeverityLevel {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'moderate';
  if (value >= 0.85) return 'critical';
  if (value >= 0.65) return 'high';
  if (value >= 0.35) return 'moderate';
  return 'low';
}

export function HomePage() {
  const { t, i18n } = useTranslation();
  const prefersReducedMotion = useReducedMotion();
  const isBangla = i18n.language.startsWith('bn');

  const [liveReports, setLiveReports] = useState<PublicReportSummary[] | null>(
    null,
  );
  const [totalCount, setTotalCount] = useState<number | null>(null);
  const [isDemoFallback, setIsDemoFallback] = useState(false);

  useEffect(() => {
    let active = true;
    fetchPublicReports(undefined, 1, 20)
      .then((res) => {
        if (!active) return;
        setLiveReports(res.items ?? []);
        setTotalCount(res.total ?? (res.items ?? []).length);
        setIsDemoFallback(false);
      })
      .catch(() => {
        if (!active) return;
        setIsDemoFallback(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const rescuedLiveCount = (liveReports ?? []).filter(
    (r) => r.status === 'Rescued',
  ).length;
  const pendingLiveCount = (liveReports ?? []).filter(
    (r) => r.status === 'Pending',
  ).length;

  const steps = [
    {
      num: '01',
      title: t('home.steps.step1Title'),
      desc: t('home.steps.step1Desc'),
      highlight: false,
    },
    {
      num: '02',
      title: t('home.steps.step2Title'),
      desc: t('home.steps.step2Desc'),
      highlight: false,
    },
    {
      num: '03',
      title: t('home.steps.step3Title'),
      desc: t('home.steps.step3Desc'),
      highlight: false,
    },
    {
      num: '04',
      title: t('home.steps.step4Title'),
      desc: t('home.steps.step4Desc'),
      highlight: true,
    },
  ];

  return (
    <div className="pb-16">
      {/* 1. HERO SECTION */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-8 sm:pt-14 pb-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-8 items-center">
          {/* Left column */}
          <motion.div
            initial={prefersReducedMotion ? undefined : { opacity: 0, y: 22 }}
            animate={prefersReducedMotion ? undefined : { opacity: 1, y: 0 }}
            transition={SPRING_SNAPPY}
            className="lg:col-span-6 space-y-6"
          >
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] shadow-xs text-xs font-semibold text-[#0F0F0F] dark:text-white">
              <span className="relative flex h-2 w-2" aria-hidden="true">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#16A34A] opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-[#16A34A]" />
              </span>
              <span>
                {isDemoFallback
                  ? t('home.badgeDemo')
                  : totalCount !== null
                    ? t('home.badgeLive', { count: totalCount })
                    : t('home.badge')}
              </span>
            </div>

            <h1 className="heading-display text-4xl sm:text-5xl lg:text-[64px] leading-[1.03] text-[#0F0F0F] dark:text-white">
              {t('home.titleLead')}{' '}
              <span className="inline-block bg-[#FFD60A] text-[#0F0F0F] px-3 py-0.5 rounded-2xl">
                {t('home.titleAccent')}
              </span>
            </h1>

            <p className="text-base sm:text-lg text-[#5C5C5C] dark:text-[#A3A3A3] max-w-xl leading-relaxed">
              {t('home.subtitle')}
            </p>

            <p className="text-sm font-bold text-[#0F0F0F] dark:text-[#FFD60A]">
              {t('home.banglaTagline')}
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link to="/report">
                <PillButton variant="yellow" size="lg">
                  <Camera size={18} strokeWidth={2.2} aria-hidden="true" />
                  {t('home.reportCta')}
                </PillButton>
              </Link>
              <Link to="/map">
                <PillButton variant="black" size="lg">
                  <MapPin size={18} strokeWidth={2} aria-hidden="true" />
                  {t('home.mapCta')}
                </PillButton>
              </Link>
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-2 text-xs font-semibold text-[#5C5C5C] dark:text-[#A3A3A3]">
              <span className="inline-flex items-center gap-1.5">
                <Check size={14} strokeWidth={2.5} className="text-[#0F766E]" aria-hidden="true" />
                {t('home.trustVerified')}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check size={14} strokeWidth={2.5} className="text-[#0F766E]" aria-hidden="true" />
                {t('home.trustOffline')}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check size={14} strokeWidth={2.5} className="text-[#0F766E]" aria-hidden="true" />
                {t('home.trustVoice')}
              </span>
            </div>
          </motion.div>

          {/* Right column: Layered photo collage + floating UI cards */}
          <div className="lg:col-span-6 relative">
            <div className="relative rounded-[32px] overflow-hidden bg-[#0F0F0F] border border-[#E5E5E5] dark:border-[#2E2E2E] shadow-[0_24px_60px_rgba(15,15,15,0.16)] aspect-[4/3] sm:aspect-[5/4]">
              <img
                src="/images/street-dog-dhaka.jpg"
                alt="Street dog in Dhaka waiting for rescue"
                className="w-full h-full object-cover opacity-90"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-tr from-[#0F0F0F]/75 via-transparent to-[#FFD60A]/20"
              />

              {/* Floating Card 1: Top-left live case card */}
              <FloatingCard
                amplitude={6}
                duration={4.8}
                delay={0.15}
                className="absolute top-4 left-4 sm:top-6 sm:left-6 max-w-[235px] rounded-[22px] bg-white/95 dark:bg-[#1C1C1C]/95 backdrop-blur-md p-3.5 shadow-xl border border-[#E5E5E5] dark:border-[#2E2E2E]"
              >
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <SeverityChip severity="critical" label={t('home.heroCard.severity')} />
                  <span className="text-[11px] font-medium text-[#5C5C5C] dark:text-[#A3A3A3]">
                    {t('home.heroCard.timeAgo')}
                  </span>
                </div>
                <p className="font-extrabold text-sm text-[#0F0F0F] dark:text-white">
                  {t('home.heroCard.title')}
                </p>
                <p className="text-[11px] text-[#5C5C5C] dark:text-[#A3A3A3]">
                  {t('home.heroCard.location')}
                </p>
                <p className="text-[11px] font-bold text-[#0F766E] dark:text-[#5EEAD4] mt-1">
                  {t('home.heroCard.volunteersNearby')}
                </p>
              </FloatingCard>

              {/* Floating Card 2: Middle-right AI suggestion card */}
              <FloatingCard
                amplitude={8}
                duration={5.4}
                delay={0.35}
                className="absolute right-4 top-1/2 -translate-y-1/2 sm:right-6 w-[220px] rounded-[22px] bg-white/95 dark:bg-[#1C1C1C]/95 backdrop-blur-md p-3.5 shadow-xl border border-[#E5E5E5] dark:border-[#2E2E2E]"
              >
                <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#5C5C5C] dark:text-[#A3A3A3] mb-1">
                  <span className="inline-flex items-center gap-1">
                    <Sparkles size={11} aria-hidden="true" />
                    {t('home.heroCard.aiTitle')}
                  </span>
                  <span className="text-[#0F0F0F] dark:text-white">87%</span>
                </div>
                <p className="text-xs font-bold text-[#0F0F0F] dark:text-white mb-1.5">
                  {t('home.heroCard.aiSeverity')}
                </p>
                <div className="h-1.5 w-full rounded-full bg-[#F4F4F4] dark:bg-[#262626] overflow-hidden mb-1.5">
                  <div className="h-full w-[87%] rounded-full bg-[#FFD60A]" />
                </div>
                <p className="text-[10px] text-[#5C5C5C] dark:text-[#A3A3A3]">
                  {t('home.heroCard.aiNote')}
                </p>
              </FloatingCard>

              {/* Floating Card 3: Bottom-left Accepted pill */}
              <FloatingCard
                amplitude={5}
                duration={4.2}
                delay={0.5}
                className="absolute bottom-4 left-4 sm:bottom-6 sm:left-6 inline-flex items-center gap-2 rounded-full bg-[#0F0F0F] text-white px-4 py-2.5 shadow-xl border border-white/15"
              >
                <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-[#0F766E] text-white">
                  <Check size={12} strokeWidth={2.5} aria-hidden="true" />
                </span>
                <span className="text-xs font-bold">
                  {t('home.heroCard.acceptedBy')}
                </span>
              </FloatingCard>
            </div>
          </div>
        </div>
      </section>

      {/* 2. LIVE STATS STRIP */}
      <ScrollReveal className="max-w-6xl mx-auto px-4 sm:px-6 mb-16">
        <div className="rounded-[28px] bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] p-6 sm:p-8 shadow-[0_12px_32px_rgba(15,15,15,0.06)]">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
            <div>
              <p className="heading-display text-3xl sm:text-4xl text-[#0F0F0F] dark:text-[#FFD60A]">
                <CountUpNumber
                  target={isDemoFallback ? DEMO_MOCK_STATS.reported : (totalCount ?? 0)}
                />
              </p>
              <p className="text-xs sm:text-sm font-medium text-[#5C5C5C] dark:text-[#A3A3A3] mt-1">
                {t('home.stats.reported')}
              </p>
            </div>
            <div>
              <p className="heading-display text-3xl sm:text-4xl text-[#0F766E] dark:text-[#5EEAD4]">
                <CountUpNumber
                  target={isDemoFallback ? DEMO_MOCK_STATS.rescued : rescuedLiveCount}
                />
              </p>
              <p className="text-xs sm:text-sm font-medium text-[#5C5C5C] dark:text-[#A3A3A3] mt-1">
                {t('home.stats.rescued')}
              </p>
            </div>
            <div>
              <p className="heading-display text-3xl sm:text-4xl text-[#0F0F0F] dark:text-white">
                <CountUpNumber
                  target={isDemoFallback ? DEMO_MOCK_STATS.volunteers : pendingLiveCount}
                />
              </p>
              <p className="text-xs sm:text-sm font-medium text-[#5C5C5C] dark:text-[#A3A3A3] mt-1">
                {isDemoFallback ? t('home.stats.volunteers') : t('admin.stats.pending')}
              </p>
            </div>
            <div>
              <p className="heading-display text-3xl sm:text-4xl text-[#0F0F0F] dark:text-white">
                <CountUpNumber
                  target={DEMO_MOCK_STATS.medianMinutes}
                  suffix={t('home.stats.minUnit')}
                />
              </p>
              <p className="text-xs sm:text-sm font-medium text-[#5C5C5C] dark:text-[#A3A3A3] mt-1">
                {t('home.stats.median')}
              </p>
            </div>
          </div>
          {isDemoFallback && (
            <div className="flex justify-end mt-4">
              <span className="px-2.5 py-0.5 rounded-full bg-[#FEF3C7] text-[#92400E] text-[11px] font-bold">
                {t('home.demoBadge')}
              </span>
            </div>
          )}
        </div>
      </ScrollReveal>

      {/* 3. HOW IT WORKS (4 STEPS) */}
      <section
        id="how-it-works"
        className="max-w-6xl mx-auto px-4 sm:px-6 mb-16"
      >
        <ScrollReveal>
          <h2 className="heading-display text-3xl sm:text-4xl text-[#0F0F0F] dark:text-white max-w-lg mb-8">
            {t('home.howItWorksHeading')}
          </h2>
        </ScrollReveal>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {steps.map((step, index) => (
            <ScrollReveal key={step.num} delay={index * 0.08}>
              <div
                className={`h-full rounded-[28px] p-6 border transition-transform hover:-translate-y-1 ${
                  step.highlight
                    ? 'bg-[#0F766E] border-[#0F766E] text-white shadow-lg'
                    : 'bg-white dark:bg-[#1C1C1C] border-[#E5E5E5] dark:border-[#2E2E2E] text-[#0F0F0F] dark:text-white'
                }`}
              >
                <span
                  className={`heading-display text-3xl block mb-4 ${
                    step.highlight
                      ? 'text-[#FFD60A]'
                      : 'text-[#FFD60A] bg-[#0F0F0F] inline-block px-3 py-1 rounded-full text-sm'
                  }`}
                >
                  {step.num}
                </span>
                <h3 className="heading-display text-xl mb-2">{step.title}</h3>
                <p
                  className={`text-sm leading-relaxed ${
                    step.highlight
                      ? 'text-teal-50'
                      : 'text-[#5C5C5C] dark:text-[#A3A3A3]'
                  }`}
                >
                  {step.desc}
                </p>
              </div>
            </ScrollReveal>
          ))}
        </div>
      </section>

      {/* 4. LIVE MAP PREVIEW & PRIVACY */}
      <ScrollReveal className="max-w-6xl mx-auto px-4 sm:px-6 mb-16">
        <div className="rounded-[32px] bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center shadow-sm">
          <div className="lg:col-span-5 space-y-4">
            <h2 className="heading-display text-2xl sm:text-3xl text-[#0F0F0F] dark:text-white">
              {t('home.mapPreview.title')}
            </h2>
            <p className="text-sm text-[#5C5C5C] dark:text-[#A3A3A3] leading-relaxed">
              {t('home.mapPreview.body')}
            </p>
            <div className="flex flex-wrap gap-2">
              <SeverityChip severity="critical" />
              <SeverityChip severity="high" />
              <SeverityChip severity="moderate" />
              <SeverityChip severity="low" />
            </div>
            <div className="pt-2">
              <Link to="/map">
                <PillButton variant="yellow">
                  <ShieldCheck size={17} strokeWidth={2} aria-hidden="true" />
                  {t('home.mapPreview.cta')}
                </PillButton>
              </Link>
            </div>
          </div>

          {/* Dark stylized map preview with pulsing markers */}
          <div className="lg:col-span-7 relative h-64 sm:h-72 rounded-[24px] bg-[#0F0F0F] overflow-hidden border border-[#2E2E2E] p-5">
            <svg
              aria-hidden="true"
              className="absolute inset-0 w-full h-full opacity-25"
              viewBox="0 0 600 320"
              fill="none"
            >
              <path d="M0 90 H600 M0 190 H600 M120 0 V320 M280 0 V320 M450 0 V320" stroke="#A3A3A3" strokeWidth="1" />
              <path d="M80 280 Q 220 170 360 120 T 540 50" stroke="#FFD60A" strokeWidth="3.5" strokeLinecap="round" />
            </svg>

            <div className="relative z-10 h-full">
              <div className="absolute top-8 left-12">
                <MapMarker severity="high" />
              </div>
              <div className="absolute top-20 left-44 flex items-center gap-2">
                <MapMarker severity="critical" selected />
                <div className="rounded-2xl bg-white text-[#0F0F0F] px-3 py-2 shadow-lg text-xs">
                  <p className="font-bold">{t('home.mapPreview.pinTitle')}</p>
                  <p className="text-[11px] text-[#5C5C5C]">{t('home.mapPreview.pinMeta')}</p>
                </div>
              </div>
              <div className="absolute bottom-10 left-1/2">
                <MapMarker severity="low" />
              </div>
              <div className="absolute bottom-14 right-14">
                <MapMarker severity="moderate" />
              </div>
            </div>
          </div>
        </div>
      </ScrollReveal>

      {/* 5. URGENT CASES ("Needs help first") */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 mb-16">
        <div className="flex items-center justify-between gap-4 mb-6">
          <h2 className="heading-display text-2xl sm:text-3xl text-[#0F0F0F] dark:text-white">
            {t('home.urgent.heading')}
          </h2>
          <Link
            to="/map"
            className="inline-flex items-center gap-1 text-sm font-bold text-[#0F0F0F] dark:text-[#FFD60A] hover:underline"
          >
            <span>{t('home.urgent.viewAll')}</span>
            <ArrowRight size={15} strokeWidth={2.2} aria-hidden="true" />
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {!isDemoFallback && liveReports && liveReports.length > 0
            ? liveReports.slice(0, 3).map((item, idx) => (
                <ScrollReveal key={item.id} delay={idx * 0.08}>
                  <Link
                    to={`/track/${item.id}`}
                    className="block h-full rounded-[28px] bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] overflow-hidden shadow-sm hover:shadow-lg transition-shadow"
                  >
                    <div className="p-5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <SeverityChip severity={getSeverityLevel(item.severity)} />
                        <span className="text-xs font-bold text-[#0F0F0F] dark:text-[#FFD60A]">
                          {item.status}
                        </span>
                      </div>
                      <h3 className="heading-display text-lg text-[#0F0F0F] dark:text-white capitalize">
                        {(item.species || t('report.aiUnknown')) +
                          ' · ' +
                          t(`report.conditions.${item.condition}`, {
                            defaultValue: item.condition,
                          })}
                      </h3>
                      <p className="text-xs text-[#5C5C5C] dark:text-[#A3A3A3]">
                        {item.address_label ??
                          `${item.coarse_location.lat.toFixed(3)}, ${item.coarse_location.lng.toFixed(3)}`}
                      </p>
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-[#0F0F0F] dark:text-[#FFD60A] pt-1">
                        <span>{t('home.urgent.trackCase')}</span>
                        <ArrowRight size={13} aria-hidden="true" />
                      </span>
                    </div>
                  </Link>
                </ScrollReveal>
              ))
            : DEMO_MOCK_CASES.map((item, idx) => (
                <ScrollReveal key={item.id} delay={idx * 0.08}>
                  <Link
                    to="/map"
                    className="block h-full rounded-[28px] bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] overflow-hidden shadow-sm hover:shadow-lg transition-shadow"
                  >
                    <div className="relative h-44 bg-[#0F0F0F]">
                      <img
                        src={item.imageUrl}
                        alt={isBangla ? item.titleBn : item.title}
                        loading="lazy"
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute top-3 left-3 flex items-center gap-2">
                        <SeverityChip severity={item.severity} />
                        {isDemoFallback && (
                          <span className="px-2 py-0.5 rounded-full bg-[#FEF3C7] text-[#92400E] text-[10px] font-bold">
                            {t('home.demoBadge')}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="p-5 space-y-2">
                      <h3 className="heading-display text-lg text-[#0F0F0F] dark:text-white">
                        {isBangla ? item.titleBn : item.title}
                      </h3>
                      <p className="text-xs text-[#5C5C5C] dark:text-[#A3A3A3]">
                        {isBangla ? item.locationBn : item.location} · {item.distanceKm} km ·{' '}
                        {isBangla ? item.timeAgoBn : item.timeAgo}
                      </p>
                      <p className="text-xs font-semibold text-[#0F0F0F] dark:text-[#FFD60A]">
                        {t('home.urgent.priorityLabel', {
                          score: item.priorityScore.toFixed(2),
                          confidence: Math.round(item.aiConfidence * 100),
                        })}
                      </p>
                    </div>
                  </Link>
                </ScrollReveal>
              ))}
        </div>
      </section>

      {/* 6. AI SUGGESTS VS VOLUNTEER CONFIRMS */}
      <ScrollReveal className="max-w-6xl mx-auto px-4 sm:px-6 mb-16">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="rounded-[28px] bg-[#FFF7CC] dark:bg-[#262626] border border-[#FFD60A]/60 p-6 sm:p-7">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#0F0F0F] dark:text-[#FFD60A]">
              {t('home.hitl.aiEyebrow')}
            </span>
            <h3 className="heading-display text-2xl text-[#0F0F0F] dark:text-white mt-2 mb-2">
              {t('home.hitl.aiTitle')}
            </h3>
            <p className="text-sm text-[#5C5C5C] dark:text-[#A3A3A3]">
              {t('home.hitl.aiBody')}
            </p>
          </div>

          <div className="rounded-[28px] bg-[#0F766E] text-white p-6 sm:p-7 shadow-md">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#FFD60A]">
              {t('home.hitl.humanEyebrow')}
            </span>
            <h3 className="heading-display text-2xl mt-2 mb-2">
              {t('home.hitl.humanTitle')}
            </h3>
            <p className="text-sm text-teal-50">{t('home.hitl.humanBody')}</p>
          </div>
        </div>
      </ScrollReveal>

      {/* 7. DARK CTA BAND */}
      <ScrollReveal className="max-w-6xl mx-auto px-4 sm:px-6">
        <div className="relative overflow-hidden rounded-[32px] bg-[#0F0F0F] text-white px-6 py-12 sm:py-16 text-center">
          <div
            aria-hidden="true"
            className="absolute -right-20 -top-20 w-72 h-72 rounded-full bg-[#FFD60A]/15 blur-3xl"
          />
          <div className="relative z-10 max-w-xl mx-auto space-y-5">
            <h2 className="heading-display text-3xl sm:text-4xl">
              {t('home.ctaBand.title')}
            </h2>
            <p className="text-sm sm:text-base text-neutral-300">
              {t('home.ctaBand.subtitle')}
            </p>
            <div className="pt-2">
              <Link to="/volunteer">
                <PillButton variant="yellow" size="lg">
                  {t('home.ctaBand.button')}
                </PillButton>
              </Link>
            </div>
          </div>
        </div>
      </ScrollReveal>
    </div>
  );
}
