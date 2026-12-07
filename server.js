// --- 3. EARN ENDPOINT (Called when user watches an ad) ---
app.post('/earn', async (req, res) => {
    try {
        const { telegram_id, points, activity_code, source_bot_code } = req.body;
        console.log(`Earn request for ID: ${telegram_id}, Points: ${points}`);
        
        // Get current balance
        const { data: user, error: fetchError } = await supabase
            .from('users')
            .select('points_balance, onkva_id')
            .eq('telegram_id', telegram_id)
            .maybeSingle();

        if (fetchError) {
            console.error("Fetch Error:", fetchError);
            return res.status(500).json({ error: fetchError.message });
        }
        if (!user) return res.status(404).json({ error: "User not found" });

        const newBalance = Number(user.points_balance) + Number(points);

        // Update user balance
        const { error: updateError } = await supabase
            .from('users')
            .update({ points_balance: newBalance })
            .eq('telegram_id', telegram_id);

        if (updateError) {
            console.error("Update Error:", updateError);
            return res.status(500).json({ error: updateError.message });
        }

        // Log transaction in Ledger
        const { error: txError } = await supabase
            .from('transactions')
            .insert([{
                onkva_id: user.onkva_id,
                source_bot_code: source_bot_code || 'ONKVA_HUB',
                tx_type: 'EARN',
                activity_code: activity_code || 'daily_checkin',
                points_delta: Number(points),
                balance_after: newBalance
            }]);

        if (txError) {
            console.error("Transaction Log Error:", txError);
            // We don't return 500 here because the balance was already updated.
            // Just log it so we can see if the table structure is wrong.
        }

        console.log(`Success! New balance: ${newBalance}`);
        res.json({ status: "success", new_balance: newBalance, message: `Earned ${points} points` });

    } catch (err) {
        console.error("Critical Earn Error:", err);
        res.status(500).json({ error: err.message });
    }
});
