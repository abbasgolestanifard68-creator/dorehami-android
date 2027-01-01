-- Owner-managed map search radius. Default aligns with the approved 50 km base radius.
CREATE TABLE IF NOT EXISTS map_runtime_settings (
  id smallint PRIMARY KEY CHECK (id = 1),
  radius_meters integer NOT NULL DEFAULT 50000
    CHECK (radius_meters >= 50000 AND radius_meters <= 2000000),
  updated_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO map_runtime_settings(id, radius_meters)
VALUES (1, 50000)
ON CONFLICT (id) DO NOTHING;

INSERT INTO access_capabilities(capability_key, description)
VALUES ('map.radius.manage', 'Read and update the global map search radius')
ON CONFLICT (capability_key) DO NOTHING;

-- The owner role is the only role granted this capability by default.
INSERT INTO access_role_capabilities(role_id, capability_id)
SELECT role.id, capability.id
FROM access_roles role
CROSS JOIN access_capabilities capability
WHERE role.role_key = 'owner'
  AND capability.capability_key = 'map.radius.manage'
ON CONFLICT DO NOTHING;
