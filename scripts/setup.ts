import { migrate, seed, close } from "../db";
async function setup() {
  try {
    await migrate();
    await seed();
    console.log("Encore is ready.");
  } finally {
    await close();
  }
}
setup().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
