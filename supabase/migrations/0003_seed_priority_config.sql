-- PawRescue Default Priority Scoring Configuration Seed
-- S_ij = alpha * severity_i + beta * ln(1 + waiting_time_i) + gamma * exp(-distance_ij / tau_km)

INSERT INTO public.priority_config (id, alpha, beta, gamma, tau_km)
VALUES (1, 0.50, 0.30, 0.20, 5.0)
ON CONFLICT (id) DO NOTHING;
