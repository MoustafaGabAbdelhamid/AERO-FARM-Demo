-- AERO-FARM starting lists. Farms are added in the app (KML upload); people by the admin.

insert into public.governorates (name_en, name_ar) values
  ('Beheira', 'البحيرة'),
  ('Giza', 'الجيزة'),
  ('Cairo', 'القاهرة'),
  ('Alexandria', 'الإسكندرية')
on conflict (name_en) do nothing;

insert into public.crops (name_en, name_ar) values
  ('Wheat', 'قمح'),
  ('Clover', 'برسيم'),
  ('Sugar beet', 'بنجر السكر'),
  ('Onion', 'بصل'),
  ('Potato', 'بطاطس'),
  ('Maize', 'ذرة'),
  ('Rice', 'أرز'),
  ('Cotton', 'قطن'),
  ('Grass', 'نجيلة')
on conflict (name_en) do nothing;
