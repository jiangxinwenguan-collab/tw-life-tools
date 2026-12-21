/* 薪資實領試算：勞保/健保/勞退（115 年官方分級表） */
(function () {
  "use strict";
  const D = window.DATA_SALARY;
  if (!D) return;
  const R = D.rates;
  const $ = s => document.querySelector(s);
  const money = n => Math.round(n).toLocaleString("zh-TW");

  // 找級距：第一個 >= 薪資 的級距，超過最高級用最高級
  function level(table, salary, pick) {
    for (const row of table) {
      const amt = pick ? pick(row) : row;
      if (salary <= amt) return row;
    }
    return table[table.length - 1];
  }

  function render() {
    const salary = Number($("#salary").value);
    const vol = Number(document.querySelector('input[name="voluntary"]:checked').value) / 100;
    if (!(salary > 0)) { $("#bigrow").innerHTML = ""; $("#detail-table tbody").innerHTML = ""; $("#level-note").textContent = "請輸入月薪。"; return; }

    const laborLv = level(D.labor, salary);                        // 勞保月投保薪資
    const healthRow = level(D.health, salary, r => r[0]);          // [投保金額, 本人, 單位]
    const pensionLv = level(D.pension, salary);                    // 勞退月提繳工資

    const laborEmp = Math.round(laborLv * R.laborRate * R.laborEmployee);
    const laborBoss = Math.round(laborLv * R.laborRate * R.laborEmployer);
    const healthEmp = healthRow[1];
    const healthBoss = healthRow[2];
    const pensionBoss = Math.round(pensionLv * R.pensionEmployer);
    const pensionSelf = Math.round(pensionLv * vol);

    const take = salary - laborEmp - healthEmp - pensionSelf;
    const bossTotal = salary + laborBoss + healthBoss + pensionBoss;

    $("#bigrow").innerHTML = `
      <div class="bigfig bigfig--best">
        <p class="what">每月實領約</p>
        <p class="val">${money(take)}<small> 元</small></p>
        <p class="note">月薪 ${money(salary)} − 勞健保 ${money(laborEmp + healthEmp)}${pensionSelf ? " − 自提 " + money(pensionSelf) : ""}</p>
      </div>
      <div class="bigfig">
        <p class="what">雇主每月為你付</p>
        <p class="val">${money(laborBoss + healthBoss + pensionBoss)}<small> 元</small></p>
        <p class="note">雇主總成本約 ${money(bossTotal)} 元（未含職災）</p>
      </div>
      <div class="bigfig">
        <p class="what">進你勞退帳戶</p>
        <p class="val">${money(pensionBoss + pensionSelf)}<small> 元/月</small></p>
        <p class="note">雇主 6% ${money(pensionBoss)}${pensionSelf ? " ＋ 自提 " + money(pensionSelf) : ""}</p>
      </div>`;

    $("#detail-table tbody").innerHTML = `
      <tr><td>勞保＋就業保險</td><td class="num">${money(laborEmp)}</td><td class="num">${money(laborBoss)}</td><td>投保薪資 ${money(laborLv)} × 12.5% × 20/70%</td></tr>
      <tr><td>全民健保（本人）</td><td class="num">${money(healthEmp)}</td><td class="num">${money(healthBoss)}</td><td>投保金額 ${money(healthRow[0])}，照官方負擔金額表</td></tr>
      <tr><td>勞退提繳</td><td class="num">${pensionSelf ? money(pensionSelf) : "0"}</td><td class="num">${money(pensionBoss)}</td><td>提繳工資 ${money(pensionLv)} × ${vol ? (vol * 100) + "%／" : ""}6%</td></tr>
      <tr class="is-best"><td>合計</td><td class="num">${money(laborEmp + healthEmp + pensionSelf)}</td><td class="num">${money(laborBoss + healthBoss + pensionBoss)}</td><td>實領 ${money(take)} 元</td></tr>`;

    $("#level-note").textContent = salary > D.labor[D.labor.length - 1]
      ? "月薪超過勞保最高投保薪資 " + money(D.labor[D.labor.length - 1]) + "，勞保以最高級計。"
      : salary < R.minWage
        ? "低於基本工資 " + money(R.minWage) + " 元，勞健保照最低投保級距算；部分工時請另查。"
        : "";
  }

  $("#calc-form").addEventListener("input", render);
  $("#calc-form").addEventListener("submit", e => e.preventDefault());
  render();
})();
