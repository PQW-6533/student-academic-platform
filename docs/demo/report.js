// Michael's half-finished lab report, same text as files/pendulum-lab-report.docx.
const todo=text=>`<p class="todo">${text}</p>`;
const row=(cells,tag='td')=>'<tr>'+cells.map(c=>`<${tag}>${c}</${tag}>`).join('')+'</tr>';
export const reportHtml=`<h1>Pendulum Lab Report</h1>
<p>Michael · Honors Physics · Dr. Patel · Period 2</p>
<p class="draft">Draft — not finished yet</p>
<h2>Purpose</h2>
<p>To find out how the length of a pendulum affects its period, and to compare our results with the formula T = 2π√(L/g).</p>
<h2>Hypothesis</h2>
<p>If the string is made longer, the period will increase, because the bob has a longer arc to travel. The mass of the bob should not change the period.</p>
<h2>Materials</h2>
<ul><li>String (about 1.2 m)</li><li>Metal washers as the bob (50 g)</li><li>Ring stand and clamp</li><li>Meter stick</li><li>Stopwatch (phone)</li><li>Protractor</li></ul>
<h2>Procedure</h2>
<ol><li>Tie the washers to the string and clamp the string to the ring stand.</li><li>Measure the length L from the clamp to the center of the washers.</li>
<li>Pull the bob back about 10° and let go without pushing.</li><li>Time 10 full swings, then divide by 10 to get the period T.</li><li>Repeat 3 trials for each length, then change the length.</li></ol>
<h2>Data</h2>
<table>${row(['Length L (m)','Trial 1, 10 swings (s)','Trial 2 (s)','Trial 3 (s)','Average T (s)'],'th')}
${row(['0.25','10.1','9.9','10.0','1.00'])}${row(['0.50','14.3','14.1','14.2','1.42'])}${row(['0.75','17.4','17.3','',''])}${row(['1.00','','','',''])}</table>
<h2>Analysis</h2>
<p>For L = 0.25 m the formula gives T = 2π√(0.25/9.8) ≈ 1.00 s, which matches our average. For L = 0.50 m the formula gives about 1.42 s, which also matches. When the length doubled, the period went up by about 1.4 times, not 2 times, so the period depends on the square root of the length.</p>
${todo('TODO: finish trial 3 for 0.75 m and all trials for 1.00 m, then make a graph of T² vs L and use the slope to find g.')}
<h2>Sources of Error</h2>${todo('TODO')}
<h2>Conclusion</h2>${todo('TODO')}`;
