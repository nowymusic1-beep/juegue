import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../index.html', import.meta.url),'utf8');
const shop=readFileSync(new URL('../tienda.js',import.meta.url),'utf8');
const add=html.match(/function addToBag\([\s\S]*?\n}\nfunction markSize/)[0].replace(/\nfunction markSize$/,'');
function setup(stock=5){
 const elements={status:{textContent:''}};
 const c=vm.createContext({cart:[],sizes:['S','M','L','XL','XXL'],stockOf:()=>stock,getModel:(_p,id)=>({id}),defaultModel:()=>({id:'m1'}),metricsTrack:()=>{},updateCart:()=>{},qs:id=>elements[id]??={},clearTimeout:()=>{},setTimeout:()=>0,timer:0});
 vm.runInContext(add,c);return c;
}
const p={id:'chile',name:'Chile'},m={id:'m1',title:'Chile roja'};
test('adds the selected quantity in a single line',()=>{const c=setup();assert.equal(c.addToBag(p,m,'M','regular',2),true);assert.equal(c.cart[0].qty,2);assert.equal(c.addToBag(p,m,'M','regular',3),true);assert.equal(c.cart.length,1);assert.equal(c.cart[0].qty,5);});
test('insufficient or invalid quantity never mutates cart',()=>{const c=setup();assert.equal(c.addToBag(p,m,'M','regular',2),true);for(const qty of [0,-1,1.5,4,NaN])assert.equal(c.addToBag(p,m,'M','regular',qty),false);assert.equal(c.cart[0].qty,2);});
test('stock and per-line cap, default quantity remains compatible',()=>{const c=setup(30);assert.equal(c.addToBag(p,m,'M','regular'),true);assert.equal(c.addToBag(p,m,'M','regular',10),false);assert.equal(c.addToBag(p,m,'M','regular',9),true);assert.equal(c.cart[0].qty,10);assert.equal(c.addToBag(p,m,'M','regular'),false);});
test('native numeric input, add and buy actions, payment gating and no synthetic sale price',()=>{assert.match(html,/id="detailQuantity"[^>]*type="number"[^>]*inputmode="numeric"/);assert.match(html,/id="detailAdd"[^>]*value="cart"/);assert.match(html,/id="detailBuy"[^>]*value="buy"/);assert.match(html,/dispatchEvent\(new Event\('juege:buy-now'\)\)/);assert.match(shop,/if\(!shop\?\.payments\)return/);assert.match(shop,/quoteData.*!quoteData\.problems\?\.length\)openShipping\(\)/);assert.match(html,/old>price\?/);});
