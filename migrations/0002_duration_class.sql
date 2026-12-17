-- Recompute duration_class from the real length (the imported CSV had copy-paste errors)
UPDATE tracks SET duration_class = CASE
  WHEN length_sec IS NULL OR length_sec <= 0 THEN duration_class
  WHEN length_sec < 180 THEN 'Short (<3 min)'
  WHEN length_sec < 360 THEN 'Standard (3–6 min)'
  WHEN length_sec < 600 THEN 'Long (6–10 min)'
  ELSE 'Extended (10+ min)'
END;
