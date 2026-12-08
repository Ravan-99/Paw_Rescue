export function isSimulatorEnabled(): boolean {
  return (
    Boolean(import.meta.env.DEV) ||
    import.meta.env.VITE_ENABLE_SIMULATOR === 'true'
  );
}
