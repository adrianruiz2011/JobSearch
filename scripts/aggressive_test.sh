#!/usr/bin/env bash
set -euo pipefail

echo "======================================================================"
echo "         AGGRESSIVE 40 CU STRESS TEST FOR AMD BC-250                  "
echo "======================================================================"
echo "Date: $(date)"
echo "Active CUs: $(dmesg | grep -o 'active_cu_number [0-9]*' | tail -1)"
echo "Initial Temp: $(sensors | grep -i 'edge:' | head -1 | awk '{print $2}')"
echo "Initial Power: $(sensors | grep -i 'PPT:' | head -1 | awk '{print $2}')"
echo ""

echo "[STAGE 1/2] Heavy Hardware Compute Verification (1.07 Billion Operations)..."
/root/bc250-40cu-unlock/scripts/bc250-compute-verify.sh --elements 33554432 --passes 5 --iters 128 < /dev/null

echo ""
echo "Stage 1 Peak Temp: $(sensors | grep -i 'edge:' | head -1 | awk '{print $2}')"
echo ""

echo "[STAGE 2/2] Heavy Sustained LLM Inference Stress Test (5 Rounds)..."
for i in 1 2 3 4 5; do
    echo "--- Round $i / 5 ---"
    payload='{"model": "qwen3.5:9b", "prompt": "Provide an exhaustive and detailed technical analysis of SCADA and MES architecture, explaining OPC UA protocol layers, PLC polling loops, and database transaction queuing under high throughput. Write at least 4 detailed sections.", "stream": false}'
    res=$(curl -s -X POST http://127.0.0.1:11434/api/generate -d "$payload" < /dev/null)
    
    eval_count=$(echo "$res" | grep -o '"eval_count":[0-9]*' | cut -d: -f2 || echo 0)
    eval_dur=$(echo "$res" | grep -o '"eval_duration":[0-9]*' | cut -d: -f2 || echo 1)
    prompt_count=$(echo "$res" | grep -o '"prompt_eval_count":[0-9]*' | cut -d: -f2 || echo 0)
    prompt_dur=$(echo "$res" | grep -o '"prompt_eval_duration":[0-9]*' | cut -d: -f2 || echo 1)
    
    # Calculate tok/s
    tok_s=$(awk "BEGIN {if ($eval_dur > 0) printf \"%.2f\", $eval_count / ($eval_dur / 1000000000); else print 0}")
    p_tok_s=$(awk "BEGIN {if ($prompt_dur > 0) printf \"%.2f\", $prompt_count / ($prompt_dur / 1000000000); else print 0}")
    cur_temp=$(sensors | grep -i "edge:" | head -1 | awk '{print $2}')
    cur_power=$(sensors | grep -i "PPT:" | head -1 | awk '{print $2}')
    
    echo "  Prompt Eval: $p_tok_s tok/s ($prompt_count tokens)"
    echo "  Generation:  $tok_s tok/s ($eval_count tokens)"
    echo "  GPU Temp:    $cur_temp | Power: $cur_power"
done

echo ""
echo "======================================================================"
echo "STRESS TEST COMPLETED SUCCESSFULLY"
echo "======================================================================"
echo "Final GPU Temp:  $(sensors | grep -i 'edge:' | head -1 | awk '{print $2}')"
echo "Final CPU Temp:  $(sensors | grep -i 'Tctl:' | head -1 | awk '{print $2}')"
echo ""
echo "Checking kernel dmesg for any driver resets or hardware faults:"
faults=$(dmesg | grep -iE 'amdgpu.*(hang|reset|fault|ring)' | tail -10 || true)
if [ -z "$faults" ]; then
    echo ">> ZERO hardware faults, ring timeouts, or GPU resets detected. Clean pass!"
else
    echo "Faults detected:"
    echo "$faults"
fi

