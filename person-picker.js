const $=id=>document.getElementById(id);
let limit=24;
export function renderPeople(){
  const select=$('people'),query=$('person-search').value.trim().toLocaleLowerCase();
  const people=[...select.options].filter(option=>option.value&&option.text.toLocaleLowerCase().includes(query));
  const grid=$('person-grid');grid.replaceChildren();
  for(const person of people.slice(0,limit)){
    const button=document.createElement('button');button.type='button';button.className='person-card';button.setAttribute('aria-pressed',String(select.value===person.value));
    const avatar=document.createElement('span'),text=document.createElement('span'),name=document.createElement('strong'),count=document.createElement('small');
    avatar.className='person-avatar';avatar.textContent=person.text.trim().slice(0,1).toLocaleUpperCase();avatar.setAttribute('aria-hidden','true');
    name.textContent=person.text;count.textContent=person.dataset.count?Number(person.dataset.count).toLocaleString('en')+' photos':'Open library';
    text.append(name,count);button.append(avatar,text);button.onclick=()=>{if(select.value===person.value)return;select.value=person.value;select.dispatchEvent(new Event('change'));renderPeople();};grid.append(button);
  }
  $('person-more').hidden=people.length<=limit;$('person-no-results').hidden=people.length>0;
}
$('person-search').oninput=()=>{limit=24;renderPeople();};
$('person-more').onclick=()=>{limit+=24;renderPeople();};
