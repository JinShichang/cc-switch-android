import {androidCommand} from '../android/commands';
import {version} from '../../package.json';
export const invoke=<T=any>(command:string,args:Record<string,any>={}):Promise<T>=>androidCommand(command,args);
export class Channel<T>{onmessage:(value:T)=>void=()=>{};}
export type UnlistenFn=()=>void;
export async function listen<T>(name:string,handler:(event:{payload:T})=>void):Promise<UnlistenFn>{const fn=(e:Event)=>handler({payload:(e as CustomEvent).detail});window.addEventListener(name,fn);return ()=>window.removeEventListener(name,fn);}
export async function emit(name:string,payload?:unknown){window.dispatchEvent(new CustomEvent(name,{detail:payload}));}
export const getVersion=async()=> version;
export const getName=async()=> 'CC Switch Android';
export type Update=any;
export async function check(_options?:unknown):Promise<Update|null>{return null;}

export const isTauri=()=>!!window.CCSwitch;
// The shared activity helper observes the Android WebView through DOM events.
export function getCurrentWindow(){
  return {
    isVisible:async()=>document.visibilityState!=='hidden',
    isMinimized:async()=>document.visibilityState==='hidden',
    isFocused:async()=>document.hasFocus(),
    onFocusChanged:async(handler:(event:{payload:boolean})=>void)=>{
      const focus=()=>handler({payload:true}),blur=()=>handler({payload:false});
      window.addEventListener('focus',focus);window.addEventListener('blur',blur);
      return ()=>{window.removeEventListener('focus',focus);window.removeEventListener('blur',blur);};
    },
    onResized:async(handler:()=>void)=>{window.addEventListener('resize',handler);return ()=>window.removeEventListener('resize',handler);},
    listen:(name:string,handler:(event:{payload:unknown})=>void)=>listen(name,handler),
  };
}
