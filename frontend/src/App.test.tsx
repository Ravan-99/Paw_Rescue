import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, beforeEach } from 'vitest';
import i18n from './i18n';
import { App } from './App';
import { WELCOME_SEEN_STORAGE_KEY } from './lib/navigation';

function renderApp(initialEntries: string[] = ['/']) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <App />
    </MemoryRouter>,
  );
}

describe('PawRescue PWA v2.0 Landing, Splash Gate & Navigation', () => {
  beforeEach(async () => {
    window.localStorage?.clear?.();
    await i18n.changeLanguage('en');
  });

  it('renders WelcomePage on first launch when pawrescue_seen_welcome is unset', async () => {
    renderApp(['/']);

    expect(
      await screen.findByRole('heading', {
        name: /see it\. report it\. save a life\./i,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /report an animal/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /i'm a volunteer/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /browse live map/i }),
    ).toBeInTheDocument();
  });

  it('renders HomePage for returning users with primary CTAs in English by default', async () => {
    window.localStorage.setItem(WELCOME_SEEN_STORAGE_KEY, '1');
    renderApp(['/']);

    expect(
      await screen.findByRole('heading', {
        name: /every street animal deserves someone who shows up/i,
      }),
    ).toBeInTheDocument();

    const main = screen.getByRole('main');
    expect(
      within(main).getByRole('link', { name: /report an animal/i }),
    ).toHaveAttribute('href', '/report');
    expect(
      screen.getByRole('link', { name: /see the live map/i }),
    ).toHaveAttribute('href', '/map');
  });

  it('provides accessible role-based logged-out navigation links without /my-reports or /design', async () => {
    renderApp(['/home']);

    expect(
      await screen.findByRole('link', { name: /skip to main content/i }),
    ).toHaveAttribute('href', '#main-content');

    const nav = screen.getByRole('navigation', { name: /primary navigation/i });
    expect(
      within(nav).getByRole('link', { name: /live map/i }),
    ).toHaveAttribute('href', '/map');
    expect(
      within(nav).getByRole('link', { name: /how it works/i }),
    ).toHaveAttribute('href', '/home#how-it-works');
    expect(
      within(nav).getByRole('link', { name: /volunteer/i }),
    ).toHaveAttribute('href', '/auth?mode=signup&role=volunteer');
    expect(within(nav).queryByRole('link', { name: /my reports/i })).toBeNull();
    expect(within(nav).queryByRole('link', { name: /design/i })).toBeNull();
  });

  it('renders the full-bleed mobile Welcome screen at /welcome', async () => {
    renderApp(['/welcome']);

    expect(
      await screen.findByRole('heading', {
        name: /see it\. report it\. save a life\./i,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /report an animal/i }),
    ).toBeInTheDocument();
  });

  it('toggles language between EN and বাংলা', async () => {
    renderApp(['/home']);

    const enButton = await screen.findByRole('button', {
      name: /switch language to english/i,
    });
    const bnButton = screen.getByRole('button', {
      name: /switch language to bangla/i,
    });

    expect(enButton).toHaveAttribute('aria-pressed', 'true');
    expect(bnButton).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(bnButton);

    await waitFor(() => {
      expect(bnButton).toHaveAttribute('aria-pressed', 'true');
    });
    expect(
      screen.getByRole('heading', {
        name: /বিপন্ন প্রতিটি পথপ্রাণীর পাশে থাকুক কেউ একজন/i,
      }),
    ).toBeInTheDocument();

    fireEvent.click(enButton);

    expect(enButton).toHaveAttribute('aria-pressed', 'true');
    expect(
      screen.getByRole('heading', {
        name: /every street animal deserves someone who shows up/i,
      }),
    ).toBeInTheDocument();
  });

  it('renders AuthPage with Sign In and Sign Up role fields', async () => {
    renderApp(['/auth']);

    expect(
      await screen.findByRole('heading', { name: /sign in to pawrescue/i }),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: /need an account\? sign up/i }),
    );
    expect(
      screen.getByRole('heading', { name: /create a pawrescue account/i }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/account role/i)).toBeInTheDocument();
  });
});
