import test from "node:test";
import assert from "node:assert/strict";
import { change, getSlot, bonus } from "../src/model.js";
import { forms, powers, natures } from "../src/lore.js";

const [one,two] = ["Аня","Лена"].map(id=>({id, name:id, role:"PLAYER"}));
const master = {id:"gm", role:"GM", party:[one,two]};
const look = {score:14, prof:2, stat:0, tone:1, look:1};
function room() {
  const data = {};
  const doAction = (actor, cmd, payload, i=0) => Object.assign(data, change(data, actor, i, cmd, payload));
  const gm = doAction.bind(null,master), player = doAction.bind(null,one);
  gm("assign",{owner:one.id});
  function create(form=0,nature=0) {
    player("hatch");
    player("form",{form});
    player("appearance",{...look,look:forms[form].looks[0]});
    player("nature",{nature});
  }
  return {gm,player,create,doAction,slot:(i=0)=>getSlot(data,i)};
}

test("Только мастер назначает яйца, игроку доступно только своё",()=>{
  const {gm,player,doAction,slot} = room();
  assert.throws(()=>player("assign",{owner:two.id},1));
  assert.throws(()=>gm("assign",{owner:one.id},1));
  assert.throws(()=>gm("assign",{owner:two.id}));
  assert.throws(()=>doAction(two,"hatch"));
  gm("assign",{owner:two.id},1);
  player("hatch");
  assert.equal(slot(1).p.step,0);
  assert.throws(()=>player("reset"));
  assert.throws(()=>player("energy"));
  assert.throws(()=>player("nature",{nature:2}));
});

test("Отвязка сохраняет существо, сброс удаляет прогресс",()=>{
  const {gm,player,create,slot,doAction}=room();
  create();
  player("learn",{power:1});
  gm("release");
  assert.throws(()=>player("care",{care:1}));
  gm("assign",{owner:two.id});
  assert.equal(slot().energy,1);
  doAction(two,"care",{care:0});
  gm("reset");
  assert.equal(slot().p.step,0);
  assert.equal(slot().gm.owner,two.id);
  assert.equal(slot().energy,2);
  assert.equal(slot().bond,0);
});

test("Все сочетания формы и природы поддерживают развитие по двум веткам",()=>{
  for(const form of forms.keys()) for(const nature of natures.keys()){
    const {gm,player,create,slot}=room();
    create(form,nature);
    assert.equal(powers(slot().p).length,6);
    const learn=power=>player("learn",{power});
    assert.throws(()=>learn(2));
    learn(1);
    assert.throws(()=>learn(1));
    assert.throws(()=>learn(2));
    for(let i=0;i<7;i++) gm("energy");
    learn(2);
    learn(3);
    assert.throws(()=>learn(5));
    learn(4);
    learn(5);
    assert.equal(slot().energy,0);
  }
});

test("Забота один раз за привал, максимум пять очков",()=>{
  const {gm,player,create,slot}=room();
  create();
  for(let i=0;i<6;i++) {
    player("care",{care:i%2});
    const {roll}=slot().p;
    assert.equal(roll.total,roll.die+4);
    assert.throws(()=>player("care",{care:0}));
    gm("rest");
  }
  assert.equal(slot().bond,5);
  assert.throws(()=>gm("love"));
});

test("Правки внешности и статов не меняют форму, природу и купленные силы",()=>{
  const {player,create,slot}=room();
  create();
  player("learn",{power:1});
  assert.throws(()=>player("edit",{...look,look:5}));
  assert.throws(()=>player("edit",{...look,score:31}));
  player("edit",{...look,look:2,score:9,prof:0});
  assert.deepEqual(bonus(slot().p),["−1","−1"]);
  assert.deepEqual(slot().p.learned,[1]);
  assert.equal(slot().p.nature,0);
});
