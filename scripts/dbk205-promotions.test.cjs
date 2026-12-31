const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const root = path.resolve(__dirname, "..");

function harness() {
  let stored = null, readError = false, role = "ADMIN", writes = 0;
  const loaded = new Map();
  const client = {
    fetch: async (query, params, options) => {
      assert.match(query, /siteSettings.*allProductsPromotion/);
      assert.equal(options.cache, "no-store");
      if (readError) throw new Error("settings unavailable");
      return stored;
    },
    transaction: () => {
      let next;
      const tx = {
        createIfNotExists: doc => { assert.equal(doc._id, "siteSettings"); return tx; },
        patch: (id, cb) => {
          assert.equal(id, "siteSettings");
          cb({ set: fields => { next = fields.allProductsPromotion; assert.equal(Object.keys(fields).length, 1); } });
          return tx;
        },
        commit: async options => { assert.equal(options.visibility, "sync"); writes++; stored = next; },
      };
      return tx;
    },
  };
  function load(file) {
    const full = path.join(root, file);
    if (loaded.has(full)) return loaded.get(full);
    const m = { exports: {} };
    loaded.set(full, m.exports);
    const compiled = ts.transpileModule(fs.readFileSync(full, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }, reportDiagnostics: true,
    });
    assert.equal(compiled.diagnostics.filter(d => d.category === ts.DiagnosticCategory.Error).length, 0);
    const req = id => {
      if (id === "server-only") return {};
      if (id === "@/sanity/lib/serverClient") return { serverClient: client };
      if (id === "@/lib/auth/api-authorization") return { getApiStaff: async roles => roles.includes(role) ? { ok: true, customerId: "admin" } : { ok: false, status: 403 } };
      if (id === "next/server") return { NextResponse: { json: (data, opts) => Response.json(data, opts) } };
      if (id.startsWith("@/")) return load(id.slice(2) + ".ts");
      if (id.startsWith(".")) return load(path.relative(root, path.resolve(path.dirname(full), id + ".ts")));
      return require(id);
    };
    new Function("require", "module", "exports", compiled.outputText)(req, m, m.exports);
    return m.exports;
  }
  return { load, setStored: value => stored = value, setReadError: value => readError = value, setRole: value => role = value, writes: () => writes };
}
const h = harness();
const core = h.load("lib/dbk205-promotion-core.ts");
const pricing = h.load("lib/product-pricing.ts");
const now = Date.parse("2026-12-31T13:00:00+03:00");
const current = {enabled:true,percent:20,startsAt:"2026-12-31T13:00",endsAt:"2027-01-01T00:00"};

test("Nairobi time correctly crosses the year at midnight, independent of host timezone", () => {
  const cfg = core.validateCampaignInput(current, now);
  assert.equal(cfg.startsAt, "2026-12-31T10:00:00.000Z");
  assert.equal(cfg.endsAt, "2026-12-31T21:00:00.000Z");
  assert.equal(core.nextNairobiMidnight(now), "2027-01-01T00:00");
  assert.equal(core.campaignStatus(cfg, now-1), "scheduled");
  assert.equal(core.campaignStatus(cfg, now), "active");
  assert.equal(core.campaignStatus(cfg, Date.parse(cfg.endsAt)-1), "active");
  assert.equal(core.campaignStatus(cfg, Date.parse(cfg.endsAt)), "expired");
});
test("invalid dates, impossible times, expired windows and invalid percentages are rejected", () => {
  for (const percent of [0,100,101,-1,20.5,"20",null]) assert.throws(() => core.validateCampaignInput({...current,percent},now));
  for (const startsAt of ["2026-02-30T00:00","2026-12-31T24:00","2026-12-31T13:00Z","invalid"]) assert.throws(() => core.validateCampaignInput({...current,startsAt},now));
  assert.throws(() => core.validateCampaignInput({...current,endsAt:current.startsAt},now));
  assert.throws(() => core.validateCampaignInput({...current,startsAt:"2026-12-30T12:00",endsAt:"2026-12-31T12:00"},now));
});
test("20%, arbitrary percentage, variant, wholesale and deeper sale all use the same shared pricing", () => {
  const p = {id:"p",name:"Product",price:1000,retailPrice:1000,bulkPromotion:{percent:20,startsAt:"2000-01-01T00:00:00Z",endsAt:"2099-01-01T00:00:00Z"},variants:[{id:"v",price:1500}]};
  assert.equal(pricing.getQuantityUnitPrice(p,1),800);
  assert.equal(pricing.getPriceComparison(p).sellingPrice,800);
  assert.equal(pricing.whatsappPromotionCatalogue([p])[0].variants[0].price,1200);
  assert.equal(pricing.getQuantityUnitPrice({...p,wholesalePrice:700,wholesaleMinQuantity:5},5),700);
  assert.equal(pricing.getQuantityUnitPrice({...p,individualSaleEnabled:true,salePrice:600},1),600);
  assert.equal(pricing.getQuantityUnitPrice({...p,bulkPromotion:{...p.bulkPromotion,percent:35}},1),650);
  assert.equal(pricing.getQuantityUnitPrice({...p,bulkPromotion:{...p.bulkPromotion,percent:100}},1),1000);
  assert.equal(pricing.getQuantityUnitPrice(p,1,undefined,Date.parse(p.bulkPromotion.endsAt)),1000);
});
test("managed configuration overrides legacy, changes WhatsApp epochs, and unlike absent config remains off after disable", async () => {
  const env = {...process.env};
  Object.assign(process.env,{DBK164_PROMOTION_ENABLED:"YES",DBK164_PROMOTION_ROUNDING:"WHOLE_KES",DBK164_PROMOTION_START:"2000-01-01T00:00:00Z",DBK164_PROMOTION_END:"2099-01-01T00:00:00Z"});
  const local=harness(), server=local.load("lib/dbk205-promotion-server.ts");
  try {
    assert.match(await server.getPromotionCacheKey(),/^dbk164:/);
    const campaign={enabled:true,percent:20,startsAt:"2000-01-01T00:00:00Z",endsAt:"2099-01-01T00:00:00Z"};
    await server.saveManagedCampaign(campaign);
    assert.equal((await server.getConfiguredBulkPromotion()).percent,20);
    const epoch=await server.getPromotionCacheKey(); assert.match(epoch,/^dbk205:20:/);
    await server.saveManagedCampaign({...campaign,percent:30});
    assert.notEqual(await server.getPromotionCacheKey(),epoch);
    await server.saveManagedCampaign({...campaign,enabled:false});
    assert.equal(await server.getPromotionCacheKey(),"off");
    local.setReadError(true); await assert.rejects(server.getConfiguredBulkPromotion(),/unavailable/);
    local.setReadError(false); local.setStored({...campaign,percent:101}); await assert.rejects(server.getConfiguredBulkPromotion(),/invalid/);
  } finally {
    for(const k of ["DBK164_PROMOTION_ENABLED","DBK164_PROMOTION_ROUNDING","DBK164_PROMOTION_START","DBK164_PROMOTION_END"]) {
      if(env[k]===undefined) delete process.env[k]; else process.env[k]=env[k];
    }
  }
});
test("ADMIN API persists a reusable schedule, validates inputs, rejects unauthorized and cross-origin writes, and disables immediately", async () => {
  const local=harness(), api=local.load("app/api/backoffice/promotions/route.ts");
  const body={enabled:true,percent:20,startsAt:core.nairobiInputValue(Date.now()-60000),endsAt:core.nextNairobiMidnight(Date.now())};
  const request=(data,origin="https://dbk.example") => new Request("https://dbk.example/api/backoffice/promotions",{method:"PATCH",headers:{"Content-Type":"application/json",Origin:origin},body:JSON.stringify(data)});
  local.setRole("STORE_STAFF");
  assert.equal((await api.GET()).status,403);assert.equal((await api.PATCH(request(body))).status,403);
  local.setRole("ADMIN");
  assert.equal((await api.PATCH(request(body,"https://other.example"))).status,403);
  assert.equal((await api.PATCH(request({...body,percent:200}))).status,400);
  assert.equal(local.writes(),0);
  const result=await api.PATCH(request(body));assert.equal(result.status,200);
  const saved=await result.json(); assert.equal(saved.source,"admin"); assert.equal(saved.campaign.percent,20); assert.equal(saved.status,"active");
  assert.equal((await api.GET()).headers.get("cache-control"),"private, no-store");
  const disabled=await api.PATCH(request({action:"disable"})); assert.equal(disabled.status,200);assert.equal((await disabled.json()).status,"inactive");
  assert.equal(local.writes(),2);
});
