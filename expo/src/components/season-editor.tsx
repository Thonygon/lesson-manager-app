import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button, SelectField } from '@/components/ui';
import { seasonKeys, seasons, type Season } from '@/lib/seasons';
import { useAppPreferences } from '@/providers/app-preferences';
import { updateSeasonOverride } from '@/services/resource-library';
import { colors } from '@/theme';

type Props = {
  kind: Parameters<typeof updateSeasonOverride>[0];
  id: string;
  initial: string;
  onSaved: (value: string | null) => void;
};

export function SeasonEditor({kind,id,initial,onSaved}: Props) {
  const {language} = useAppPreferences();
  const index = language === 'es' ? 1 : language === 'tr' ? 2 : 0;
  const [value,setValue] = useState(initial);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  const label = ['Seasonal collection','Colección de temporada','Dönemsel koleksiyon'][index];
  const options = [
    {value:'auto',label:['Automatic','Automática','Otomatik'][index]},
    ...seasonKeys.map(value=>({value,label:seasons[value][index]})),
    {value:'none',label:['Exclude from collections','Excluir de las colecciones','Koleksiyonlara ekleme'][index]},
  ];
  async function save() {
    const next = value === 'auto' ? null : value as Season | 'none';
    setBusy(true);
    try {
      await updateSeasonOverride(kind,id,next);
      onSaved(next);
      setMessage(['Collection saved','Colección guardada','Koleksiyon kaydedildi'][index]);
    } catch {
      setMessage(['Could not save this collection.','No se pudo guardar la colección.','Koleksiyon kaydedilemedi.'][index]);
    } finally { setBusy(false); }
  }
  return <View style={{gap:8}}>
    <Text style={{color:colors.ink,fontWeight:'700'}}>{label}</Text>
    <SelectField label={label} options={options} value={value} onChange={v=>{if (!busy) {setMessage('');setValue(v);}}} />
    {value !== initial && <Button secondary disabled={busy} onPress={()=>void save()}>
      {['Save collection','Guardar colección','Koleksiyonu kaydet'][index]}</Button>}
    {!!message && <Text accessibilityLiveRegion="polite" style={{color:colors.ink}}>{message}</Text>}
  </View>;
}
