// URL de tu Apps Script (no cambies si ya funciona)
const API_URL = "https://script.google.com/macros/s/AKfycyboT6uV_PxbbCz9vn4HfNvEk9t5DCyafjy7_awX7zqt4TUJx3_v7DlvWo3wO19HE/exec";

// --- Helpers de red ---
// Nuevo Apps Script esperado: ?table=patients o ?table=visits
async function apiGet(table) {
  const url = table ? API_URL + "?table=" + encodeURIComponent(table) : API_URL;
  const res = await fetch(url);
  return res.json();
}

async function apiPost(payload) {
  const res = await fetch(API_URL, { method: "POST", body: JSON.stringify(payload) });
  const txt = await res.text();
  return txt;
}

// --- Registro de pacientes ---
document.addEventListener("DOMContentLoaded", () => {
  const regForm = document.getElementById("patientRegister");
  if (regForm) {
    regForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(regForm);
      const data = Object.fromEntries(fd.entries());

      // Normalizar checkboxes
      ["hx_ischemic","hx_dm","hx_htn","hx_af","hx_copd","hx_smoke","hx_alcohol","hx_other"]
        .forEach(k => { data[k] = regForm.querySelector(`[name="${k}"]`).checked ? "Sí" : "No"; });

      const payload = { type: "patient", ...data };
      try {
        await apiPost(payload);
        document.getElementById("msgReg").textContent = "✅ Paciente guardado";
        regForm.reset();
      } catch (e) { document.getElementById("msgReg").textContent = "❌ Error al guardar"; }
    });
  }

  // Seguimiento: búsqueda + completar tabla medicamentos
  const btnSearch = document.getElementById("btnSearch");
  const resultsDiv = document.getElementById("searchResults");
  const visitForm = document.getElementById("visitForm");
  const selPatient = document.getElementById("selPatient");

  if (btnSearch) {
    btnSearch.addEventListener("click", async () => {
      const name = document.getElementById("searchName").value.trim().toLowerCase();
      const pid = document.getElementById("searchId").value.trim().toLowerCase();
      resultsDiv.textContent = "Buscando...";

      let patients = [];
      try { patients = await apiGet("patients"); } catch (e) {}

      // patients esperado: matriz [[headers..], [rows..]]
      const rows = patients.slice(1).map(r => ({ 
        date: r[0], name: r[1], id: r[2], age: r[3], sex: r[4],
        hx_ischemic: r[5], hx_dm: r[6], hx_htn: r[7], hx_af: r[8], hx_copd: r[9],
        hx_smoke: r[10], hx_alcohol: r[11], hx_other: r[12]
      }));

      const filtered = rows.filter(r => 
        (name && r.name && r.name.toLowerCase().includes(name)) ||
        (pid && r.id && r.id.toLowerCase().includes(pid))
      );

      if (filtered.length === 0) {
        resultsDiv.textContent = "Sin coincidencias";
        return;
      }

      resultsDiv.innerHTML = filtered.map(r => `
        <button class="px-3 py-2 border rounded-lg mr-2 mb-2 select-patient" data-name="${r.name}" data-id="${r.id}">
          ${r.name} — ID: ${r.id}
        </button>
      `).join("");

      resultsDiv.querySelectorAll(".select-patient").forEach(btn => {
        btn.addEventListener("click", () => {
          const name = btn.getAttribute("data-name");
          const id = btn.getAttribute("data-id");
          document.getElementById("patientId").value = id;
          selPatient.textContent = name + " (ID " + id + ")";
          visitForm.classList.remove("hidden");
          renderMedsTable();
        });
      });
    });
  }

  // Guardar visita
  if (visitForm) {
    visitForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(visitForm);
      const data = Object.fromEntries(fd.entries());

      // Medicamentos seleccionados por FEVI (3 columnas)
      const meds = collectSelectedMeds();
      const payload = { type: "visit", ...data, meds };
      try { 
        await apiPost(payload); 
        document.getElementById("msgVisit").textContent = "✅ Visita guardada";
        visitForm.reset();
      } catch (e) {
        document.getElementById("msgVisit").textContent = "❌ Error al guardar";
      }
    });
  }

  // Filtro de columnas por FEVI
  const feviFilter = document.getElementById("feviFilter");
  if (feviFilter) {
    feviFilter.addEventListener("change", () => {
      const v = feviFilter.value;
      [".col-hfrEF",".col-hfmrEF",".col-hfpEF"].forEach(sel => {
        document.querySelectorAll(sel).forEach(el => el.classList.remove("hidden"));
      });
      if (v === "hfrEF") document.querySelectorAll(".col-hfmrEF, .col-hfpEF").forEach(el=>el.classList.add("hidden"));
      if (v === "hfmrEF") document.querySelectorAll(".col-hfrEF, .col-hfpEF").forEach(el=>el.classList.add("hidden"));
      if (v === "hfpEF") document.querySelectorAll(".col-hfrEF, .col-hfmrEF").forEach(el=>el.classList.add("hidden"));
    });
  }

  // Dashboard charts
  const nyhaPie = document.getElementById("nyhaPie");
  const drugBar = document.getElementById("drugBar");
  const feviLine = document.getElementById("feviLine");

  (async () => {
    if (nyhaPie || drugBar || feviLine) {
      let visits = [];
      try { visits = await apiGet("visits"); } catch (e) { visits = []; }
      // visits esperado: [[headers..], [rows..]]
      const rows = (visits.slice ? visits.slice(1) : []);

      // NYHA pie
      if (nyhaPie && rows.length) {
        const counts = {I:0,II:0,III:0,IV:0};
        rows.forEach(r => { const ny = (r[10]||"").toString().toUpperCase(); if (counts[ny]!==undefined) counts[ny]++; });
        new Chart(nyhaPie, {
          type:"pie", data:{ labels:Object.keys(counts), datasets:[{ data:Object.values(counts) }] }
        });
      }

      // Drug usage bar (simple conteo por clases)
      if (drugBar && rows.length) {
        const classes = ["IECA","ARA-II","ARNI","BB","MRA","SGLT2i","Diuréticos"];
        const usage = classes.map(()=>0);
        rows.forEach(r=>{
          try {
            const medsJson = r[13]; // col MedsJSON según README
            const obj = JSON.parse(medsJson||"{}");
            if (obj.hfrEF?.length || obj.hfmrEF?.length || obj.hfpEF?.length) {
              const set = new Set();
              ["hfrEF","hfmrEF","hfpEF"].forEach(k=>{
                (obj[k]||[]).forEach(m=>set.add(m.class));
              });
              set.forEach(cls=>{
                const idx = classes.indexOf(cls);
                if (idx>=0) usage[idx]++;
              });
            }
          } catch(_e){}
        });
        new Chart(drugBar, { type:"bar", data:{ labels:classes, datasets:[{ label:"Pacientes con clase", data:usage }] } });
      }

      // FEVI line (toma visitas ordenadas por fecha, agrupa por patientId)
      if (feviLine && rows.length) {
        const map = new Map();
        rows.forEach(r=>{
          const pid = r[1] || ""; // patientId
          const fecha = r[12]; // FechaVisita
          const fevi = parseFloat(r[2]||"");
          if (!pid || isNaN(fevi)) return;
          if (!map.has(pid)) map.set(pid, []);
          map.get(pid).push({ x: new Date(fecha), y: fevi });
        });
        const datasets = Array.from(map.entries()).map(([pid, arr])=>({ label: "ID " + pid, data: arr.sort((a,b)=>a.x-b.x) }));
        new Chart(feviLine, { type:"line", data:{ datasets } });
      }
    }
  })();
});

// --- Medicamentos ---
const MEDS = [
  { name:"Enalapril", class:"IECA",
    hfrEF:["2.5 mg c/12h","5 mg c/12h","10 mg c/12h"],
    hfmrEF:["2.5 mg c/12h","5 mg c/12h"],
    hfpEF:["Considerar"] },
  { name:"Ramipril", class:"IECA",
    hfrEF:["2.5 mg/d","5 mg/d","10 mg/d"], hfmrEF:["2.5 mg/d","5 mg/d"], hfpEF:["Considerar"] },
  { name:"Losartán", class:"ARA-II",
    hfrEF:["25 mg/d","50 mg/d","100 mg/d"], hfmrEF:["25 mg/d","50 mg/d"], hfpEF:["Seleccionar"] },
  { name:"Valsartán", class:"ARA-II",
    hfrEF:["40 mg c/12h","80 mg c/12h","160 mg c/12h"], hfmrEF:["40 mg c/12h","80 mg c/12h"], hfpEF:["Seleccionar"] },
  { name:"Sacubitrilo/Valsartán", class:"ARNI",
    hfrEF:["24/26 mg c/12h","49/51 mg c/12h","97/103 mg c/12h"], hfmrEF:["24/26","49/51"], hfpEF:["Considerar"] },
  { name:"Bisoprolol", class:"BB",
    hfrEF:["1.25 mg/d","2.5 mg/d","5 mg/d","10 mg/d"], hfmrEF:["1.25 mg/d","2.5 mg/d"], hfpEF:["Seleccionar"] },
  { name:"Carvedilol", class:"BB",
    hfrEF:["3.125 mg c/12h","6.25 mg c/12h","12.5 mg c/12h","25 mg c/12h"], hfmrEF:["3.125 mg c/12h","6.25 mg c/12h"], hfpEF:["Seleccionar"] },
  { name:"Metoprolol succinato", class:"BB",
    hfrEF:["12.5 mg/d","25 mg/d","50 mg/d","100 mg/d","200 mg/d"], hfmrEF:["12.5","25","50"], hfpEF:["Seleccionar"] },
  { name:"Espironolactona", class:"MRA",
    hfrEF:["12.5 mg/d","25 mg/d","50 mg/d"], hfmrEF:["12.5 mg/d","25 mg/d"], hfpEF:["Considerar"] },
  { name:"Eplerenona", class:"MRA",
    hfrEF:["25 mg/d","50 mg/d"], hfmrEF:["25 mg/d"], hfpEF:["Considerar"] },
  { name:"Dapagliflozina", class:"SGLT2i",
    hfrEF:["10 mg/d"], hfmrEF:["10 mg/d"], hfpEF:["10 mg/d"] },
  { name:"Empagliflozina", class:"SGLT2i",
    hfrEF:["10 mg/d"], hfmrEF:["10 mg/d"], hfpEF:["10 mg/d"] },
  { name:"Furosemida", class:"Diuréticos",
    hfrEF:["20 mg/d","40 mg/d","80 mg/d"], hfmrEF:["20 mg/d","40 mg/d"], hfpEF:["20 mg/d","40 mg/d"] },
  { name:"Torasemida", class:"Diuréticos",
    hfrEF:["5 mg/d","10 mg/d","20 mg/d"], hfmrEF:["5 mg/d","10 mg/d"], hfpEF:["5 mg/d","10 mg/d"] }
];

function renderMedsTable() {
  const body = document.getElementById("medsBody");
  if (!body) return;
  body.innerHTML = "";
  MEDS.forEach((m, idx) => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td class="border p-2 font-semibold">${m.name} <span class="text-xs text-slate-500">(${m.class})</span></td>
      <td class="border p-2 col-hfrEF">
        ${selectHtml("hfrEF", idx, m.hfrEF)}
      </td>
      <td class="border p-2 col-hfmrEF">
        ${selectHtml("hfmrEF", idx, m.hfmrEF)}
      </td>
      <td class="border p-2 col-hfpEF">
        ${selectHtml("hfpEF", idx, m.hfpEF)}
      </td>`;
    body.appendChild(tr);
  });
}

function selectHtml(col, idx, options) {
  const opts = (options||[]).map(o => `<option value="${o}">${o}</option>`).join("");
  return `<select class="border rounded p-1 w-full medsel" data-col="${col}" data-index="${idx}">
            <option value="">—</option>
            ${opts}
          </select>`;
}

function collectSelectedMeds() {
  const sel = Array.from(document.querySelectorAll(".medsel"));
  const out = { hfrEF:[], hfmrEF:[], hfpEF:[] };
  sel.forEach(s => {
    if (!s.value) return;
    const idx = parseInt(s.getAttribute("data-index"));
    const col = s.getAttribute("data-col");
    const med = MEDS[idx];
    out[col].push({ name: med.name, dose: s.value, class: med.class });
  });
  return out;
}
