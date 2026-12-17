// 2026-11-07: ProQuest may expose the same native PDF anchor under PFT or OBJ.
export default {
  name: "proquest",
  description: "ProQuest: click the media.proquest.com PFT/OBJ PDF anchor",
  build: () => String.raw`(()=>{const a=[...document.querySelectorAll("a[href]")].find(a=>/media\.proquest\.com\/media\/hms\/(?:PFT|OBJ)\//i.test(a.href));if(a)a.click();return {mode:"click-download",publisher:"proquest",found:!!a,clicked:!!a};})()`,
};
