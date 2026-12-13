"""Deterministic lyrics/provider tests. No network or model weights are required."""
import importlib.util
import json
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

spec=importlib.util.spec_from_file_location('gaudo_semantic',Path(__file__).resolve().parents[1]/'server/src/semantic.py')
semantic=importlib.util.module_from_spec(spec);spec.loader.exec_module(semantic)

class SongTextTests(unittest.TestCase):
    def test_timed_multilingual_lyrics_keep_real_timestamps(self):
        rows=semantic.parse_lrc('[ar:Fixture]\n[00:01.20][00:13.20] Ein schöner Tag am Meer\n[00:20.00] 海边快乐的一天',30)
        self.assertEqual([row['start'] for row in rows],[1.2,13.2,20.0])
        result={'segments':rows};semantic.mark_refrains(result)
        self.assertEqual(rows[0]['refrain'],rows[1]['refrain'])
        self.assertTrue(all(row['end']>row['start'] for row in rows))
    def test_lookup_rejects_another_song_version(self):
        record={'id':1,'trackName':'Fixture','artistName':'Example','duration':120,'syncedLyrics':'[00:01] Example line\n[00:02] Another line'}
        with patch.object(semantic,'lyric_request',side_effect=lambda endpoint,params:record if endpoint=='get' else [record]),patch.object(semantic.time,'sleep'):
            result=semantic.lookup_song('unused',{'title':'Fixture','artist':'Example'},180)
        self.assertNotIn('segments',result)
    def test_plain_lyrics_are_not_assigned_invented_times(self):
        record={'id':1,'trackName':'Fixture','artistName':'Example','duration':120,'plainLyrics':'Example text without timing','syncedLyrics':None}
        with patch.object(semantic,'lyric_request',return_value=record):result=semantic.lookup_song('unused',{'title':'Fixture','artist':'Example'},120)
        self.assertEqual(result['referenceLyrics'],'Example text without timing');self.assertNotIn('segments',result)
    def test_timed_online_text_skips_transcription_models(self):
        rows=[{'start':0,'end':2,'text':'Ein schöner Tag am Meer','reliable':True},{'start':2,'end':4,'text':'A happy day by the sea','reliable':True}]
        with tempfile.TemporaryDirectory() as folder,patch.object(semantic,'root',return_value=Path(folder)),patch.object(semantic,'read_audio_metadata',return_value=({},4)),patch.object(semantic,'lookup_song',return_value={'segments':rows,'title':'Fixture','artist':'Example'}),patch.object(semantic,'ensure_speech_model',side_effect=AssertionError('Speech model should not be loaded')):
            path=Path(folder)/'song.audio';path.write_bytes(b'fixture');db=semantic.database();result=semantic.transcribe(path,db,online=True)
            self.assertEqual(result['textSource'],'LRCLIB timed lyrics');db.close()
    def test_offline_transcription_never_calls_song_lookup(self):
        segment=SimpleNamespace(start=0,end=2,text='Ein schöner Tag am Meer',avg_logprob=-.2,no_speech_prob=.05,compression_ratio=1.1)
        class Model:
            def __init__(self,*args,**kwargs):pass
            def transcribe(self,*args,**kwargs):return iter([segment]),SimpleNamespace(language='de',duration=2)
        fake=SimpleNamespace(WhisperModel=Model)
        with tempfile.TemporaryDirectory() as folder,patch.object(semantic,'root',return_value=Path(folder)),patch.object(semantic,'read_audio_metadata',return_value=({},2)),patch.object(semantic,'lookup_song',side_effect=AssertionError('Offline mode made an online lookup')),patch.object(semantic,'ensure_speech_model',return_value=folder),patch.dict(sys.modules,{'faster_whisper':fake}):
            path=Path(folder)/'song.audio';path.write_bytes(b'fixture');db=semantic.database();result=semantic.transcribe(path,db,online=False);self.assertEqual(result['language'],'de');self.assertEqual(result['textSource'],'Local Whisper transcription');self.assertTrue(semantic.transcribe(path,db,online=False)['cached']);db.close()

if __name__=='__main__':unittest.main()
