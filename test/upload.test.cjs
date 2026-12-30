const test = require('node:test');
const assert = require('node:assert/strict');
const { Superbed } = require('../dist/nodes/Superbed/Superbed.node.js');
const { SuperbedApi } = require('../dist/credentials/SuperbedApi.credentials.js');

const fixture = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/au8AAAAASUVORK5CYII=', 'base64');
const id = 'f034ab53-0bad-42fe-9412-66b64da4ec2f';
const url = 'https://pic1.imgdd.cc/item.png';
const success = {success:true,total:1,succeed:1,failed:0,files:[{id,url}]};

function context(options = {}) {
  const calls = [];
  const ctx = {
    getInputData: () => Array.from({length: options.count ?? 1}, () => ({json:{sku:'example'}})),
    getNodeParameter: (name) => ({resource:'image',operation:'upload',binaryPropertyName:'data'})[name],
    getNode: () => ({name:'Superbed',type:'n8n-nodes-superbed.superbed',typeVersion:1,position:[0,0],parameters:{}}),
    continueOnFail: () => !!options.continueOnFail,
    helpers: {
      assertBinaryData(i, field) {
        assert.equal(field,'data'); if (options.missing) throw new Error('missing');
        return {mimeType: options.mime ?? 'image/png'};
      },
      async getBinaryDataBuffer() { return options.bytes ?? fixture; },
      async httpRequestWithAuthentication(credential, request) {
        calls.push({credential,request});
        if (options.error) throw new Error('upstream response mentions secret-test-value');
        return options.response ?? success;
      }
    }
  };
  return {ctx,calls};
}

test('binary upload uses the fixed international multipart endpoint and returns a linked URL', async () => {
  const {ctx,calls} = context({count:2});
  const [outputs] = await new Superbed().execute.call(ctx);
  assert.deepEqual(outputs, [0,1].map(item => ({json:{id,url},pairedItem:{item}})));
  assert.equal(calls.length,2);
  for (const {credential,request} of calls) {
    assert.equal(credential,'superbedApi');
    assert.equal(request.url,'https://api.superbed.cc/api/v1/upload/');
    assert.equal(request.method,'POST');
    assert.equal(request.disableFollowRedirect,true);
    assert.equal(request.sendCredentialsOnCrossOriginRedirect,false);
    const boundary = request.headers['Content-Type'].split('boundary=')[1];
    assert.ok(request.body.includes(Buffer.from('--'+boundary+'\r\n')));
    assert.ok(request.body.includes(Buffer.from('name="files"; filename="image.png"')));
    assert.ok(request.body.includes(fixture));
    assert.ok(request.body.includes(Buffer.from('\r\n--'+boundary+'--\r\n')));
  }
  assert.notEqual(calls[0].request.headers['Content-Type'],calls[1].request.headers['Content-Type']);
});

test('private n8n credential field and read-only test', () => {
  const credential = new SuperbedApi();
  assert.equal(credential.properties[0].typeOptions.password,true);
  assert.equal(credential.test.request.baseURL,'https://api.superbed.cc');
  assert.equal(credential.test.request.method,'GET');
  assert.equal(credential.restrictToSupportedNodes,true);
  assert.equal(credential.test.request.disableFollowRedirect,true);
});

for (const [name,opts] of [
  ['missing binary',{missing:true}], ['non-image MIME',{mime:'application/pdf'}],
  ['prototype MIME',{mime:'constructor'}], ['empty data',{bytes:Buffer.alloc(0)}],
  ['oversized data',{bytes:Buffer.alloc(20*1024*1024+1)}],
  ['mislabeled binary',{bytes:Buffer.from('not an image')}]
]) {
  test(name + ' never uploads', async () => {
    const {ctx,calls} = context({...opts,continueOnFail:true});
    const [out] = await new Superbed().execute.call(ctx);
    assert.equal(calls.length,0);
    assert.equal(typeof out[0].json.error,'string');
    assert.deepEqual(out[0].pairedItem,{item:0});
  });
}
for (const [name,response] of [
  ['invalid envelope',{success:false}],
  ['partial upload',{...success,failed:1}],
  ['missing UUID',{...success,files:[{id:'not-an-id',url}]}],
  ['insecure URL',{...success,files:[{id,url:'http://example.test/file.png'}]}],
  ['URL credentials',{...success,files:[{id,url:'https://secret-test-value@example.test/file.png'}]}],
]) {
  test(name + ' fails without leaking returned data', async () => {
     const {ctx} = context({response,continueOnFail:true});
     const [out] = await new Superbed().execute.call(ctx);
     assert.equal(typeof out[0].json.error,'string');
     assert.equal(out[0].json.url,undefined);
     assert.ok(!JSON.stringify(out).includes('secret-test-value'));
  });
}
test('upstream error is sanitized for both error modes', async () => {
  let {ctx} = context({error:true,continueOnFail:true});
  const [out] = await new Superbed().execute.call(ctx);
  assert.ok(!JSON.stringify(out).includes('secret-test-value'));
  ({ctx} = context({error:true}));
  await assert.rejects(new Superbed().execute.call(ctx), e => !e.message.includes('secret-test-value') && e.message.includes('Superbed upload failed'));
});
