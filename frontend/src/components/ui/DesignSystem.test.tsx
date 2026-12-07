import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { I18nextProvider } from 'react-i18next';
import i18n from '../../i18n';
import { DesignSystemPage } from '../../pages/DesignSystemPage';
import {
  CaseCard,
  ConfidenceBar,
  PillButton,
  SeverityChip,
  SlideToAccept,
  StatusTimeline,
  ToastViewport,
} from './index';

describe('Design System v2.0 signature components', () => {
  it('renders PillButton variants with accessible text', () => {
    render(
      <div>
        <PillButton variant="yellow">Report Now</PillButton>
        <PillButton variant="black">Start Rescue</PillButton>
      </div>,
    );
    expect(screen.getByRole('button', { name: 'Report Now' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start Rescue' })).toBeInTheDocument();
  });

  it('renders SeverityChip with text label and icon (never color-only)', () => {
    render(<SeverityChip severity="critical" />);
    expect(screen.getByText('Critical')).toBeInTheDocument();
  });

  it('supports keyboard/click fallback on SlideToAccept', async () => {
    const onAccept = vi.fn();
    render(<SlideToAccept label="Slide to accept" onAccept={onAccept} />);

    const btn = screen.getByRole('button', { name: 'Slide to accept' });
    fireEvent.click(btn);

    await waitFor(() => expect(onAccept).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('button', { name: 'Accepted' })).toBeDisabled();
  });

  it('renders ConfidenceBar with progressbar role and AI suggestion badge', () => {
    render(<ConfidenceBar label="Dog · Injured" value={0.87} />);
    expect(screen.getByText('AI suggestion')).toBeInTheDocument();
    expect(screen.getByText('87%')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '87');
  });

  it('renders CaseCard and StatusTimeline', () => {
    render(
      <div>
        <CaseCard
          title="Injured dog, hind leg"
          location="Dhanmondi 27 · area ~400 m"
          timeAgo="14 min ago"
          severity="critical"
          distanceLabel="0.8 km"
          etaLabel="8 min"
        />
        <StatusTimeline currentStatus="Rescued" />
      </div>,
    );
    expect(screen.getByText('Injured dog, hind leg')).toBeInTheDocument();
    expect(screen.getByText('0.8 km')).toBeInTheDocument();
    expect(screen.getByText('Rescued')).toBeInTheDocument();
  });

  it('renders /design showcase route and toggles dark theme', () => {
    render(
      <MemoryRouter>
        <I18nextProvider i18n={i18n}>
          <DesignSystemPage />
          <ToastViewport />
        </I18nextProvider>
      </MemoryRouter>,
    );

    expect(
      screen.getByRole('heading', { name: /tokens & signature components/i }),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: /toggle light and dark mode/i }),
    );
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    // Reset back to light mode
    fireEvent.click(
      screen.getByRole('button', { name: /toggle light and dark mode/i }),
    );
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });
});
