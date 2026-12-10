"""Run directly. GAUDO_TEST_TRACK can point to an additional local recording."""
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

import numpy as np
from scipy.io.wavfile import write

SCRIPT = Path(__file__).resolve().parents[1]/"server/src/beats.py"


class SoundtrackTest(unittest.TestCase):
    def analyze(self, data, cache):
        env = dict(os.environ, GAUDO_MUSIC_CACHE=cache)
        return json.loads(subprocess.check_output([sys.executable,str(SCRIPT)],input=data,env=env))

    def test_tempo_change_and_silence(self):
        sr = 22050
        samples = np.zeros(16*sr,dtype=np.float32)
        times = np.r_[np.arange(.5,8,.5),np.arange(8,15.9,.4)]
        for t in times:
            i = round(t*sr)
            samples[i:i+500] = np.hanning(500)*np.sin(np.arange(500)*.23)
        with tempfile.TemporaryDirectory() as cache:
            for data in [samples,samples*0]:
                buf = io.BytesIO()
                write(buf,sr,data)
                result = self.analyze(buf.getvalue(),cache)
                self.assertEqual(result["duration"],16)
                self.assertEqual(result,self.analyze(buf.getvalue(),cache))
                if data.any():
                    self.assertGreater(len(result["beats"]),8)
                    errors = [min(abs(t-u) for u in times) for t in result["beats"]]
                    self.assertLess(np.median(errors),.08)
                    for left,right,period in [(2,6,.5),(10,14,.4)]:
                        local = [t for t in result["beats"] if left<=t<=right]
                        self.assertGreater(len(local),4)
                        self.assertAlmostEqual(np.median(np.diff(local)),period,delta=.045)
                    self.assertGreater(len(result["onsets"]),25)
                else:
                    self.assertEqual(result["beats"],[])

    @unittest.skipUnless(os.environ.get("GAUDO_TEST_TRACK"),"Set GAUDO_TEST_TRACK to a music recording")
    def test_recording(self):
        with tempfile.TemporaryDirectory() as cache:
            result = self.analyze(Path(os.environ["GAUDO_TEST_TRACK"]).read_bytes(),cache)
            self.assertGreater(len(result["beats"]),8)
            self.assertTrue(result["envelope"])
            self.assertEqual(sorted(result["beats"]),result["beats"])


if __name__ == "__main__":
    unittest.main()
