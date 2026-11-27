import { readFile } from "node:fs/promises";
for (const file of ["1.18.json", "17.json", "5.json"]) {
  const index = JSON.parse(await readFile(`D:/你的世界/.minecraft/assets/indexes/${file}`, "utf8"));
  const keys = Object.keys(index.objects ?? {});
  const textureKeys = keys.filter((k) => k.includes("textures/"));
  console.log(file, "objects", keys.length, "textures", textureKeys.length);
  console.log(" sample:", keys.slice(0, 5).join(" | "));
  console.log(" tex sample:", textureKeys.slice(0, 5).join(" | "));
}
