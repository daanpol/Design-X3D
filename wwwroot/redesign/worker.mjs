import {screen} from './screen.mjs';
self.onmessage=async({data})=>{
  try{postMessage(await screen(data));}
  catch(e){postMessage({error:e.message});}
};
