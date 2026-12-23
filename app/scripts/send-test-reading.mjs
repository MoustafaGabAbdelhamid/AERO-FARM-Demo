// Pretends to be a sensor box: sends one reading to the iot-ingest server function.
// Use it to test the sensor card before the real box is ready, and as the
// reference for what the box must send. From the app folder:
//
//   $env:DEVICE_KEY = "<the box's key, shown once when the admin added the sensor>"
//   node scripts/send-test-reading.mjs            # made-up values
//   node scripts/send-test-reading.mjs 28 31 60   # soil moisture %, air temp °C, humidity %
//
// The device key stays in your terminal. Also set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY
// (the same two values as in .env.local).

const URL = process.env.SUPABASE_URL;
const PUBLISHABLE = process.env.SUPABASE_PUBLISHABLE_KEY;
if (!URL || !PUBLISHABLE) {
  console.error("Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY first.");
  process.exit(1);
}
const KEY = process.env.DEVICE_KEY;
if (!KEY || !KEY.startsWith("dev_")) {
  console.error("Set DEVICE_KEY first (it starts with dev_).");
  process.exit(1);
}

const [soil, temp, hum] = process.argv.slice(2).map(Number);
const reading = {
  soil_moisture_pct: Number.isFinite(soil) ? soil : Math.round(25 + Math.random() * 15),
  air_temp_c: Number.isFinite(temp) ? temp : Math.round((20 + Math.random() * 8) * 10) / 10,
  air_humidity_pct: Number.isFinite(hum) ? hum : Math.round(45 + Math.random() * 20),
  battery_v: 3.9,
};

const res = await fetch(`${URL}/functions/v1/iot-ingest`, {
  method: "POST",
  headers: { apikey: PUBLISHABLE, "x-device-key": KEY, "Content-Type": "application/json" },
  body: JSON.stringify(reading),
});
console.log(res.status, await res.text(), reading);
