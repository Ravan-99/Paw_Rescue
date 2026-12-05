import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, beforeEach } from 'vitest';
import i18n from './i18n';
import { App } from './App';

function renderApp(initialEntries: string[] = ['/']) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <App />
    </MemoryRouter>,
  );
}

describe('PawRescue PWA shell', () => {
  beforeEach(async () => {
    window.localStorage?.clear?.();
    await i18n.changeLanguage('en');
  });

  it('renders the hero section and primary CTAs in English by default', () => {
    renderApp();

    expect(
      screen.getByRole('heading', {
        name: /fast, compassionate rescue for street animals in need/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole('link', { name: /report an animal/i }),
    ).toHaveAttribute('href', '/report');
    expect(
      screen.getByRole('link', { name: /view live map/i }),
    ).toHaveAttribute('href', '/map');
  });

  it('provides accessible primary navigation links and skip link', () => {
    renderApp();

    expect(
      screen.getByRole('link', { name: /skip to main content/i }),
    ).toHaveAttribute('href', '#main-content');

    const nav = screen.getByRole('navigation', { name: /primary navigation/i });
    expect(
      within(nav).getByRole('link', { name: /report animal/i }),
    ).toHaveAttribute('href', '/report');
    expect(
      within(nav).getByRole('link', { name: /live map/i }),
    ).toHaveAttribute('href', '/map');
    expect(
      within(nav).getByRole('link', { name: /volunteer dashboard/i }),
    ).toHaveAttribute('href', '/volunteer');
    expect(
      within(nav).getByRole('link', { name: /sign in/i }),
    ).toHaveAttribute('href', '/auth');
  });

  it('toggles language between EN and বাংলা', () => {
    renderApp();

    const enButton = screen.getByRole('button', {
      name: /switch language to english/i,
    });
    const bnButton = screen.getByRole('button', {
      name: /switch language to bangla/i,
    });

    expect(enButton).toHaveAttribute('aria-pressed', 'true');
    expect(bnButton).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(bnButton);

    expect(bnButton).toHaveAttribute('aria-pressed', 'true');
    expect(enButton).toHaveAttribute('aria-pressed', 'false');
    expect(
      screen.getByRole('heading', {
        name: /বিপন্ন পথপ্রাণীর জন্য দ্রুত ও সহানুভূতিশীল উদ্ধার সেবা/i,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('navigation', { name: /প্রধান নেভিগেশন/i }),
    ).toBeInTheDocument();

    fireEvent.click(enButton);

    expect(enButton).toHaveAttribute('aria-pressed', 'true');
    expect(
      screen.getByRole('heading', {
        name: /fast, compassionate rescue for street animals in need/i,
      }),
    ).toBeInTheDocument();
  });

  it('renders AuthPage gracefully without Supabase env vars', () => {
    renderApp(['/auth']);

    expect(
      screen.getByRole('heading', { name: /sign in to pawrescue/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      /supabase environment variables/i,
    );

    fireEvent.click(
      screen.getByRole('button', { name: /need an account\? sign up/i }),
    );
    expect(
      screen.getByRole('heading', { name: /create a pawrescue account/i }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/account role/i)).toBeInTheDocument();
  });
});
