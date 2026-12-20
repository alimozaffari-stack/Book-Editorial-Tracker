import React, {useRef, useState} from 'react';
import { formatStageEffectiveDate } from '../domain/chapterStageHistory';
import { CalendarDays } from 'lucide-react';
import { feedbackDateForHistory } from '../utils/submissionUtils';

export function displayDate(value = '') {
  const iso = feedbackDateForHistory(value);
  return iso ? formatStageEffectiveDate(iso) : value;
}

export function ChapterDate({label, name, value, onChange, max, min, disabled, inputRef, hint}: {
  min?:string; disabled?:boolean; inputRef?:React.Ref<HTMLInputElement>; hint?:string;
  max?:string; label:string; name:string; value:string; onChange:(name:string,value:string)=>void;
}) {
  const [touched,setTouched] = useState(false);
  const [edited,setEdited] = useState(false);
  const iso = feedbackDateForHistory(value);
  const future = !!max && !!iso && iso > max;
  const early = !!min && !!iso && iso < min;
  const warning = early || future || (edited && (touched || value.length >= 10) && !!value && !iso);
  const id = React.useId();
  const picker = useRef<HTMLInputElement>(null);
  const pickerOpened = useRef(false);
  const [pickerError,setPickerError] = useState(false);
  return <div className="text-sm font-medium text-gray-700">
    <label className="mb-1 block" htmlFor={id}>{label}</label>
    <div className="flex items-center gap-2">
      <input ref={inputRef} disabled={disabled} id={id} aria-label={label} type="text" name={name} value={value} placeholder="DD/MM/YYYY"
        className="min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-2"
        aria-invalid={warning || undefined} aria-describedby={warning ? id+'-hint' : hint}
        onBlur={()=>setTouched(true)} onChange={e=>{setEdited(true);onChange(name,e.target.value);}} />
      <span className="relative inline-flex shrink-0">
        <button disabled={disabled} type="button" aria-label={'Choose '+label+' from calendar'}
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg border bg-white text-accent disabled:opacity-50"
          onBlur={()=>{pickerOpened.current = false;}}
          onKeyDown={event=>{
            if (event.key === 'Escape' && pickerOpened.current) {
              event.stopPropagation();
              pickerOpened.current = false;
            }
          }}
          onClick={()=>{
            try { picker.current!.showPicker(); pickerOpened.current = true; setPickerError(false); }
            catch { setPickerError(true); }
          }}>
          <CalendarDays size={18} aria-hidden="true" />
        </button>
        <input min={min} disabled={disabled} ref={picker} tabIndex={-1} aria-hidden="true" type="date" max={max} value={iso}
          className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
          onChange={e=>{
            pickerOpened.current = false;
            if (!e.target.value) return;
            const [year,month,day] = e.target.value.split('-');
            onChange(name,day+'/'+month+'/'+year);
          }} />
      </span>
    </div>
    {pickerError && <p role="alert" className="mt-1 text-sm text-red-800">Calendar unavailable. Enter the date as DD/MM/YYYY.</p>}
    {warning && <p id={id+'-hint'} role="alert" className="date-warning mt-1 text-sm">{early ? label+' must be on or after '+displayDate(min)+'.' : future ? label+' cannot be in the future. Enter today or an earlier date.' : label+' · Check this date. Use DD/MM/YYYY or YYYY-MM-DD for a complete date.'}</p>}
  </div>;
}

export function today() {
  const now = new Date();
  return new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
}

export function invalidEntry(iso:string, min = '') {
  return !!iso && (feedbackDateForHistory(iso) !== iso || iso < min || iso > today());
}

export function IsoDate({value,onChange,...props}: Omit<React.ComponentProps<typeof ChapterDate>,'name'|'onChange'> & {onChange:(iso:string)=>void}) {
  return <ChapterDate {...props} name={React.useId()}
    value={/^\d{4}-\d\d-\d\d$/.test(value) ? value.split('-').reverse().join('/') : value}
    onChange={(_,raw)=>onChange(feedbackDateForHistory(raw) || raw)} />;
}
