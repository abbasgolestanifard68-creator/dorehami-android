import { test } from "node:test";
import assert from "node:assert/strict";
import { Pool } from "pg";

test("PostGIS supports indexed geography distance and 250m privacy snapping", { skip: !process.env.DATABASE_URL }, async () => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const result = await pool.query<{
      within_radius: boolean;
      approximate_latitude: number;
      approximate_longitude: number;
      exact_latitude: number;
      exact_longitude: number;
    }>(
      `SELECT
         ST_DWithin(
           ST_SetSRID(ST_MakePoint(51.3890, 35.6892), 4326)::geography,
           ST_SetSRID(ST_MakePoint(51.3950, 35.6930), 4326)::geography,
           25000
         ) AS within_radius,
         ST_Y(ST_Transform(ST_SnapToGrid(ST_Transform(ST_SetSRID(ST_MakePoint(51.3950, 35.6930), 4326), 3857), 250.0), 4326)) AS approximate_latitude,
         ST_X(ST_Transform(ST_SnapToGrid(ST_Transform(ST_SetSRID(ST_MakePoint(51.3950, 35.6930), 4326), 3857), 250.0), 4326)) AS approximate_longitude,
         35.6930::double precision AS exact_latitude,
         51.3950::double precision AS exact_longitude`,
    );
    const row = result.rows[0];
    assert.equal(row.within_radius, true);
    assert.notEqual(row.approximate_latitude, row.exact_latitude);
    assert.notEqual(row.approximate_longitude, row.exact_longitude);
  } finally {
    await pool.end();
  }
});
