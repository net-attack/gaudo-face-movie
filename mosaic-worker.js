import {planMosaic} from './mosaic-plan.mjs';
onmessage=event=>{
 try{const {image,pool,options}=event.data;const plan=planMosaic(image,pool,options,(value,total,stage)=>postMessage({progress:{value,total,stage}}),preview=>postMessage({preview}));postMessage({plan});}
 catch(error){postMessage({error:error.message});}
};
