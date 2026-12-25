// Shows failed tests as annotations on the GitHub run and pull request
module.exports = async function* (events) {
    for await (const { type, data } of events) {
        if (type !== 'test:fail') continue;
        const error = data.details.error.cause || data.details.error;
        const message = String(error.message || error).slice(0, 1500)
            .replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
        yield `::error title=${data.name.replace(/[:,]/g, ' ')}::${message}\n`;
    }
};
