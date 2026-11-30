import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectKeyPermissions} from '../live-service/src/adapters/ccxt.mjs';
const exchange=authorities=>({id:'bitget',private_spot_get_v2_spot_account_info:async()=>({code:'00000',data:{authorities}})});
test('Bitget key inspection detects trading and blocks withdrawals',async()=>{const checked=await inspectKeyPermissions(exchange(['coow','cpow','stow']),{id:'bitget'});assert.equal(checked.checked,true);assert.equal(checked.trading,true);assert.equal(checked.withdrawals,false);assert.deepEqual(checked.authorities,['coow','cpow','stow']);});
test('Bitget key inspection detects withdrawal permission',async()=>{const checked=await inspectKeyPermissions(exchange(['coow','wwow']),{id:'bitget'});assert.equal(checked.withdrawals,true);});
