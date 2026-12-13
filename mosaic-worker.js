import {planMosaic} from './mosaic-plan.mjs';
onmessage=event=>{
 try{const {image,pool,options}=event.data;const plan=planMosaic(image,pool,options,(value,total)=>postMessage({progress:{value,total}}));postMessage({plan});}
 catch(error){postMessage({error:error.message});}
};
