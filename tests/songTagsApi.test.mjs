import test from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import ts from "typescript"
import * as vocabulary from "../config/music-tags.mjs"
import * as limits from "../libs/songUploadLimits.mjs"

async function load(path, dependencies = {}) {
  const compiled = ts.transpileModule(await readFile(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const compiledModule = { exports: {} }
  const executeModule = new Function("require", "module", "exports", compiled)

  executeModule(name => {
    assert.ok(name in dependencies, name);
    return dependencies[name]
  }, compiledModule, compiledModule.exports)

  return compiledModule.exports
}

class NextResponse extends Response {
  static json(data, options) { return new NextResponse(JSON.stringify(data), options) }
}
const tags = await load("../libs/songTags.ts", { "../config/music-tags.mjs": vocabulary })

test("non-administrators cannot create songs or change tags, before storage/catalog writes", async () => {
  let touches = 0

  const deniedDatabase = { from: () => {
    touches++;
    throw Error("Unexpected catalog access")
  } }

  const common = { "next/server":{NextResponse}, "@/libs/songTags":tags, "@/libs/songTagDatabase": { explainTagWriteError: async error => tags.songTagDatabaseError(error) }, "@/libs/getOwnerIds":{isOwnerId:()=>false},
    "@/libs/helpers":{getSafeStoragePath:()=>"unused"}, "@/libs/storageObjectPath": {}, "@/libs/imageFiles": {} }

  const create = await load("../app/api/songs/route.ts", {...common, uniqid:()=>"unused",
    "@/libs/errorText": { errorText: error => String(error) },
    "@/libs/songCreateGuard": {}, "@/libs/imageFiles": {}, "@/libs/songUploadRow": {},
    "@/libs/songUploadLimits.mjs": limits, "@/libs/songRequests": {}, "@/libs/songRequestPublish": {},
    "@/libs/songRequestHttp": {}, "@/libs/songRequestMedia": {},
    "@/libs/supabaseAdmin":{supabaseAdmin:deniedDatabase}, "../backup/requireUser":{requireUser:async()=>({userId:"listener",email:"listener@example.invalid"})} })
  assert.equal((await create.POST(new Request("https://music.jokik.fi/api/songs",{method:"POST"}))).status,403)
  const edit = await load("../app/api/songs/[id]/route.ts", {...common, "@/libs/commerceAdmin":{commerceAdmin:deniedDatabase},
    "@/libs/commerceHttp":{requireCommerceUser:async()=>({id:"listener"}),commerceError:()=>NextResponse.json({error:"Invalid"},{status:400})},
    "@/libs/supabaseServer":{createRouteHandlerClient:()=>{}}, "@/libs/playlistAccess":{getSongAccess:()=>{}} })
  const response=await edit.PATCH(new Request("https://music.jokik.fi/api/songs/7",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({title:"Song",author:"Artist",tags:["happy"]})}),{params:Promise.resolve({id:"7"})})
  assert.equal(response.status,403)
  const tagsOnly = await edit.PATCH(new Request("https://music.jokik.fi/api/songs/7", {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tags: ["happy"] }),
  }), { params: Promise.resolve({ id: "7" }) })
  assert.equal(tagsOnly.status, 403)
  assert.equal(touches,0)
})

test("administrator edits normalize and clear tags; invalid tags never write", async () => {
  const writes=[]

  const query={select:()=>query,eq:()=>query,limit:()=>query,maybeSingle:async()=>({data:{user_id:"administrator",image_path:null},error:null}),
    update: values => ({ eq: () => {
      writes.push(values)
      return Object.assign(Promise.resolve({ error: null }), {
        select: () => ({ maybeSingle: async () => ({ data: { tags: values.tags }, error: null }) }),
      })
    } }) }

  const edit=await load("../app/api/songs/[id]/route.ts", {
    "next/server":{NextResponse},"@/libs/songTags":tags,"@/libs/songTagDatabase":{explainTagWriteError:async error=>tags.songTagDatabaseError(error)},"@/libs/getOwnerIds":{isOwnerId:id=>id==="administrator"},
    "@/libs/helpers":{getSafeStoragePath:()=>"unused"},"@/libs/commerceAdmin":{commerceAdmin:{from:()=>query}},
    "@/libs/commerceHttp":{requireCommerceUser:async()=>({id:"administrator"}),commerceError:()=>NextResponse.json({error:"Invalid"},{status:400})},
    "@/libs/supabaseServer":{createRouteHandlerClient:()=>{}},"@/libs/playlistAccess":{getSongAccess:()=>{}},
    "@/libs/storageObjectPath": {}, "@/libs/imageFiles": {} })
  const request=tags=>new Request("https://music.jokik.fi/api/songs/7",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({title:"Song",author:"Artist",tags})})
  const params={params:Promise.resolve({id:"7"})}
  assert.equal((await edit.PATCH(request([" HAPPY ","happy","slow"]),params)).status,200)
  assert.deepEqual(writes[0].tags,["happy","slow"])
  assert.equal((await edit.PATCH(request([]),params)).status,200)
  assert.deepEqual(writes[1].tags,[])
  assert.equal((await edit.PATCH(request(["<script>"]),params)).status,400)
  assert.equal(writes.length,2)

  const response = await edit.PATCH(new Request("https://music.jokik.fi/api/songs/7", {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tags: [" AMBIENT "] }),
  }), params)
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { tags: ["ambient"] })
  assert.deepEqual(writes[2], { tags: ["ambient"] })
})

test("song edit returns whether login is required in any playlist", async () => {
  let restricted = true

  const songQuery = {
    select: () => songQuery, eq: () => songQuery,
    maybeSingle: async () => ({ data: { user_id: "administrator", image_path: null }, error: null }),
    update: () => ({ eq: async () => ({ error: null }) }),
  }

  const membershipQuery = {
    select: () => membershipQuery, eq: () => membershipQuery, limit: () => membershipQuery,
    maybeSingle: async () => ({ data: { song_id: 7 }, error: null }),
  }

  const accessQuery = {
    select: () => accessQuery, eq: () => accessQuery,
    limit: async () => ({ data: restricted ? [{ song_id: 7 }] : [], error: null }),
  }

  const edit = await load("../app/api/songs/[id]/route.ts", {
    "next/server": { NextResponse }, "@/libs/songTags": tags, "@/libs/songTagDatabase": { explainTagWriteError: async error => tags.songTagDatabaseError(error) },
    "@/libs/getOwnerIds": { isOwnerId: () => true }, "@/libs/helpers": { getSafeStoragePath: () => "unused" },
    "@/libs/commerceAdmin": { commerceAdmin: { from: table => table === "19_songs" ? songQuery : table === "19_playlist_songs" ? membershipQuery : accessQuery } },
    "@/libs/commerceHttp": { requireCommerceUser: async () => ({ id: "administrator" }), commerceError: () => NextResponse.json({ error: "Invalid" }, { status: 400 }) },
    "@/libs/supabaseServer": { createRouteHandlerClient: () => {} }, "@/libs/playlistAccess": { getSongAccess: () => {} },
    "@/libs/storageObjectPath": {}, "@/libs/imageFiles": {},
  })
  const request = () => new Request("https://music.jokik.fi/api/songs/7", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: "Song", author: "Artist" }) })
  const params = { params: Promise.resolve({ id: "7" }) }
  assert.equal((await (await edit.PATCH(request(), params)).json()).login_restricted, true)
  restricted = false
  assert.equal((await (await edit.PATCH(request(), params)).json()).login_restricted, false)
})
